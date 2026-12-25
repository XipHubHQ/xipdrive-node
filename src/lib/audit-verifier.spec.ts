/**
 * An audit trail verified (`audit-verifier.ts`): a checkpoint's ECDSA signature must always hold;
 * its ML-DSA-65 signature, made since the second signature, only adds, and must hold too where the
 * runtime can check it. Where it cannot, the verdict is ECDSA's and says which checkpoints went
 * unchecked.
 */
import {
  canonical,
  checkpointBytes,
  GENESIS_HASH,
  pqCheckpointBytes,
  type AuditCheckpoint,
  type AuditFields,
  type AuditPublicKey,
} from '../contracts/index.js';
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyAuditTrail } from './audit-verifier.js';

const ORG = '01JCB5K2M3N4P5Q6R7S8T9V0W1';
const AT = '2026-12-18T03:00:00.000Z';
const NOT_PQ_TRUSTED = 'a checkpoint is not signed by a trusted post-quantum key';

const ecdsa = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const mlDsa = generateKeyPairSync('ml-dsa-65');
const otherMlDsa = generateKeyPairSync('ml-dsa-65');

const pemOf = (key: KeyObject): string => String(key.export({ format: 'pem', type: 'spki' }));

/** The keys a reader trusts: ECDSA's, and ML-DSA-65's beside it. */
const KEYS: AuditPublicKey = {
  key_id: 'ecdsa-1',
  spki_pem: pemOf(ecdsa.publicKey),
  post_quantum: { key_id: 'ml-dsa-1', spki_pem: pemOf(mlDsa.publicKey) },
};
const ECDSA_ONLY: AuditPublicKey = { key_id: 'ecdsa-1', spki_pem: pemOf(ecdsa.publicKey) };

/** An event of the org's chain after `prev`, hashed as the service hashes it. */
function eventAfter(seq: number, prev: string): AuditFields & { hash: string } {
  const fields: AuditFields = {
    org_id: ORG,
    seq,
    at: AT,
    actor: { principal: 'key:01JCB6V3X4Y5Z6A7B8C9D0E1F2', kind: 'agent' },
    operation: 'read.item',
    targets: [],
    outcome: 'done',
    code: null,
    operation_id: null,
    client_address: null,
    client_agent: null,
    detail: {},
    prev_hash: prev,
  };
  return { ...fields, hash: createHash('sha256').update(canonical(fields)).digest('hex') };
}

const FIRST = eventAfter(1, GENESIS_HASH);
const SECOND = eventAfter(2, FIRST.hash);

/** A checkpoint of `event`, signed with ECDSA, and with ML-DSA-65 unless `second` is false. */
function checkpointOf(event: { seq: number; hash: string }, second = true): AuditCheckpoint {
  const unsigned = { org_id: ORG, seq: event.seq, hash: event.hash, at: AT, key_id: 'ecdsa-1' };
  const signature = sign('sha256', checkpointBytes(unsigned), {
    key: ecdsa.privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  if (!second) return { ...unsigned, signature };
  const pq = { ...unsigned, pq_key_id: 'ml-dsa-1' };
  return {
    ...pq,
    signature,
    pq_signature: sign(null, pqCheckpointBytes(pq), mlDsa.privateKey).toString('base64url'),
  };
}

/** The trail's lines: the events, then the checkpoints. */
function linesOf(
  events: readonly object[],
  checkpoints: readonly AuditCheckpoint[],
): readonly unknown[] {
  return [
    ...events.map((event) => ({ kind: 'event', ...event })),
    ...checkpoints.map((checkpoint) => ({ kind: 'checkpoint', ...checkpoint })),
  ];
}

describe('a checkpoint signed both ways', () => {
  afterEach(() => vi.restoreAllMocks());

  it('verifies when both signatures hold, and says nothing was unchecked', async () => {
    const checkpoint = checkpointOf(SECOND);
    expect(Buffer.from(checkpoint.pq_signature ?? '', 'base64url')).toHaveLength(3309);
    const verdict = await verifyAuditTrail(linesOf([FIRST, SECOND], [checkpoint]), KEYS);
    expect(verdict).toEqual({
      valid: true,
      head: { seq: 2, hash: SECOND.hash },
      checkpoint,
    });
  });

  it('verifies a checkpoint made before the second signature by ECDSA alone, as it always did', async () => {
    const old = checkpointOf(SECOND, false);
    expect(old).not.toHaveProperty('pq_signature');
    const verdict = await verifyAuditTrail(linesOf([FIRST, SECOND], [old]), KEYS);
    expect(verdict).toMatchObject({ valid: true, head: { seq: 2 } });
    expect(verdict).not.toHaveProperty('post_quantum_unchecked');
  });

  it("refuses a checkpoint whose ML-DSA signature is another's, naming the checkpoint", async () => {
    const checkpoint = checkpointOf(SECOND);
    const forged = {
      ...checkpoint,
      pq_signature: sign(
        null,
        pqCheckpointBytes({ ...checkpoint, pq_key_id: 'ml-dsa-1' }),
        otherMlDsa.privateKey,
      ).toString('base64url'),
    };
    expect(await verifyAuditTrail(linesOf([FIRST, SECOND], [forged]), KEYS)).toEqual({
      valid: false,
      seq: 2,
      reason: NOT_PQ_TRUSTED,
    });
  });

  it('refuses a checkpoint whose ML-DSA signature covers another checkpoint, or another key id', async () => {
    const earlier = checkpointOf(FIRST);
    const moved = { ...checkpointOf(SECOND), pq_signature: earlier.pq_signature };
    expect(await verifyAuditTrail(linesOf([FIRST, SECOND], [moved]), KEYS)).toMatchObject({
      valid: false,
      reason: NOT_PQ_TRUSTED,
    });
    const renamed = { ...checkpointOf(SECOND), pq_key_id: 'ml-dsa-2' };
    const keys: AuditPublicKey = {
      ...KEYS,
      post_quantum: { key_id: 'ml-dsa-2', spki_pem: pemOf(mlDsa.publicKey) },
    };
    expect(await verifyAuditTrail(linesOf([FIRST, SECOND], [renamed]), keys)).toMatchObject({
      valid: false,
      reason: NOT_PQ_TRUSTED,
    });
  });

  it('refuses a checkpoint that names a post-quantum key the reader does not trust', async () => {
    const strangers: AuditPublicKey = {
      ...KEYS,
      post_quantum: { key_id: 'ml-dsa-other', spki_pem: pemOf(otherMlDsa.publicKey) },
    };
    expect(
      await verifyAuditTrail(linesOf([FIRST, SECOND], [checkpointOf(SECOND)]), strangers),
    ).toEqual({
      valid: false,
      seq: 2,
      reason: NOT_PQ_TRUSTED,
    });
  });

  it('refuses half of a second signature, and a post-quantum key that does not import', async () => {
    const { pq_signature: dropped, ...half } = checkpointOf(SECOND);
    expect(dropped).toBeDefined();
    expect(await verifyAuditTrail(linesOf([FIRST, SECOND], [half]), KEYS)).toMatchObject({
      valid: false,
      reason: NOT_PQ_TRUSTED,
    });
    const broken: AuditPublicKey = {
      ...KEYS,
      post_quantum: { key_id: 'ml-dsa-1', spki_pem: 'not a key' },
    };
    expect(
      await verifyAuditTrail(linesOf([FIRST, SECOND], [checkpointOf(SECOND)]), broken),
    ).toMatchObject({
      valid: false,
      reason: NOT_PQ_TRUSTED,
    });
  });

  it('never lets the second signature stand in for a wrong ECDSA one', async () => {
    const checkpoint = checkpointOf(SECOND);
    const wrong = { ...checkpoint, signature: checkpointOf(FIRST).signature };
    expect(await verifyAuditTrail(linesOf([FIRST, SECOND], [wrong]), KEYS)).toEqual({
      valid: false,
      seq: 2,
      reason: 'a checkpoint is not signed by a trusted key',
    });
  });

  it('checks the kept checkpoint by both signatures too', async () => {
    const kept = checkpointOf(FIRST);
    const rest = linesOf([SECOND], [checkpointOf(SECOND)]);
    expect(await verifyAuditTrail(rest, KEYS, kept)).toMatchObject({
      valid: true,
      head: { seq: 2 },
    });
    const altered = { ...kept, pq_signature: checkpointOf(SECOND).pq_signature };
    expect(await verifyAuditTrail(rest, KEYS, altered)).toEqual({
      valid: false,
      seq: 1,
      reason: NOT_PQ_TRUSTED,
    });
  });

  it('judges by ECDSA alone where the reader gives no post-quantum key, and says which went unchecked', async () => {
    const verdict = await verifyAuditTrail(
      linesOf([FIRST, SECOND], [checkpointOf(FIRST), checkpointOf(SECOND)]),
      ECDSA_ONLY,
    );
    expect(verdict).toMatchObject({
      valid: true,
      head: { seq: 2 },
      post_quantum_unchecked: { seqs: [1, 2], because: 'key' },
    });
  });

  it('judges by ECDSA alone where the runtime has no ML-DSA, learned by importing, and says so', async () => {
    const subtle = globalThis.crypto.subtle;
    const imported = Object.getPrototypeOf(subtle).importKey;
    vi.spyOn(subtle, 'importKey').mockImplementation(
      async (...asked: unknown[]): Promise<InstanceType<typeof CryptoKey>> => {
        const algorithm = asked[2];
        const name =
          typeof algorithm === 'object' && algorithm !== null && 'name' in algorithm
            ? algorithm.name
            : algorithm;
        if (name === 'ML-DSA-65')
          throw new DOMException('Unrecognized algorithm name', 'NotSupportedError');
        return Reflect.apply(imported, subtle, asked);
      },
    );
    const verdict = await verifyAuditTrail(linesOf([FIRST, SECOND], [checkpointOf(SECOND)]), KEYS);
    expect(verdict).toMatchObject({
      valid: true,
      head: { seq: 2 },
      post_quantum_unchecked: { seqs: [2], because: 'runtime' },
    });
    // The first signature is still required, whatever the runtime lacks.
    const wrong = { ...checkpointOf(SECOND), signature: checkpointOf(FIRST).signature };
    expect(await verifyAuditTrail(linesOf([FIRST, SECOND], [wrong]), KEYS)).toMatchObject({
      valid: false,
      reason: 'a checkpoint is not signed by a trusted key',
    });
  });
});

/** `FIRST` with `changed`, hashed over its own fields as the service would hash it. */
function firstWith(changed: object): AuditFields & { hash: string } {
  const fields = { ...FIRST, ...changed, hash: undefined };
  return { ...fields, hash: createHash('sha256').update(canonical(fields)).digest('hex') };
}

describe('a trail holding more than this release knows', () => {
  it('verifies a line with a value its list doesn’t name and one past a limit, over the same fields', async () => {
    const later = firstWith({ outcome: 'held', client_agent: 'a'.repeat(600) });

    const verdict = await verifyAuditTrail(linesOf([later], [checkpointOf(later)]), KEYS);

    expect(verdict).toMatchObject({ valid: true, head: { seq: 1, hash: later.hash } });
  });

  it.each([
    ['a signature that isn’t base64url', { signature: 'not+a/signature==' }],
    ['a number below nought', { seq: -1 }],
    ['a hash cut short', { hash: FIRST.hash.slice(0, 10) }],
    ['a time that is none', { at: 'yesterday' }],
  ])('answers a checkpoint holding %s, and never throws', async (_name, damage) => {
    const damaged = { ...checkpointOf(FIRST), ...damage };

    const verdict = await verifyAuditTrail(linesOf([FIRST], [damaged]), KEYS);

    expect(verdict).toMatchObject({ valid: false });
  });

  it('refuses a number too large for JSON, which canonical JSON would write as null', async () => {
    const held = firstWith({ detail: { size: null } });
    const lines = linesOf([held], [checkpointOf(held)]).map((line) =>
      JSON.stringify(line).replace('"size":null', '"size":1e999'),
    );

    const verdict = await verifyAuditTrail(
      lines.map((line): unknown => JSON.parse(line)),
      KEYS,
    );

    expect(verdict).toEqual({
      valid: false,
      seq: 1,
      reason: 'a line is not an audit event or checkpoint',
    });
  });

  it('refuses a line of a kind it doesn’t know, which nothing covers', async () => {
    const lines = linesOf([FIRST], [checkpointOf(FIRST)]);

    const verdict = await verifyAuditTrail([...lines, { ...SECOND, kind: 'note' }], KEYS);

    expect(verdict).toEqual({
      valid: false,
      seq: 2,
      reason: 'a line is not an audit event or checkpoint',
    });
  });
});
