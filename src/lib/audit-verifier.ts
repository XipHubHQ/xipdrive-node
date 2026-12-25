/**
 * An audit trail verified with public keys alone, by WebCrypto, so a
 * browser, a host or an auditor's script checks it the same way. Each event must follow the one
 * before: numbered next, chained to its hash, and hashed over its own fields. The hashes alone
 * prove nothing, since anyone can recompute them: the trail holds only when a checkpoint signed by
 * a trusted key names its last event, by its hash. Every other checkpoint must name an event the
 * trail holds; one naming an event past the trail's end means the trail was cut short. A
 * checkpoint kept from an earlier read anchors the trail where it resumes, so a reader verifies
 * page after page, keeping each page's checkpoint for the next. A line is read by its members'
 * names and types, so one holding a value or passing a limit this release doesn't know still
 * verifies, over the same fields; a member this release doesn't know is no part of them.
 *
 * Every checkpoint's ECDSA signature must verify. A checkpoint made since the second signature
 * also carries an ML-DSA-65 signature, which only adds: where the runtime can check it, it must
 * verify too; where it cannot, the trail is judged by ECDSA alone and the verdict says which
 * checkpoints went unchecked. Whether a runtime can is learned by importing the key, never from a
 * version.
 */
import {
  AuditCheckpoint,
  AuditLine,
  canonical,
  checkpointBytes,
  GENESIS_HASH,
  pqCheckpointBytes,
  readAnswer,
  safeReadAnswer,
  type AuditPublicKey,
} from '../contracts/index.js';
import { z } from 'zod';

export type AuditVerdict =
  | {
      readonly valid: true;
      readonly head: { readonly seq: number; readonly hash: string };
      /** The signed checkpoint that vouches for the head: keep it to verify the next page from. */
      readonly checkpoint: AuditCheckpoint;
      /**
       * Present only where checkpoints carry an ML-DSA-65 signature that was not checked: their
       * numbers, and why. `runtime`: this runtime has no ML-DSA. `key`: no post-quantum key was
       * given among `keys`.
       */
      readonly post_quantum_unchecked?: {
        readonly seqs: readonly number[];
        readonly because: 'runtime' | 'key';
      };
    }
  | {
      readonly valid: false;
      /** The first event, or the checkpoint's event, that does not follow. */
      readonly seq: number;
      readonly reason: string;
    };

type VerifyingKey = InstanceType<typeof CryptoKey>;

function bytesOfBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The kinds of line a trail has: one of another kind is nothing the chain or a checkpoint covers. */
const LINE_KINDS: ReadonlySet<string> = new Set(['event', 'checkpoint']);

/** ML-DSA-65, FIPS 204, by WebCrypto's name for it. */
const POST_QUANTUM = { name: 'ML-DSA-65' };

/** What importKey reads of an algorithm here: ECDSA's names its curve, ML-DSA's is its name alone. */
interface KeyAlgorithm {
  readonly name: string;
  readonly namedCurve?: string;
}

async function importSpki(spkiPem: string, algorithm: KeyAlgorithm): Promise<VerifyingKey> {
  const body = spkiPem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '').replace(/\s/g, '');
  return globalThis.crypto.subtle.importKey('spki', bytesOfBase64(body), algorithm, false, [
    'verify',
  ]);
}

async function importKey(publicKey: AuditPublicKey): Promise<VerifyingKey> {
  return importSpki(publicKey.spki_pem, { name: 'ECDSA', namedCurve: 'P-256' });
}

/** The post-quantum keys the reader trusts, or why none can check a signature. */
type PostQuantumKeys =
  | { readonly kind: 'keys'; readonly byId: ReadonlyMap<string, VerifyingKey> }
  | { readonly kind: 'none'; readonly because: 'runtime' | 'key' };

/**
 * Imports each post-quantum key by trying: a runtime without ML-DSA refuses the algorithm by name
 * (`NotSupportedError`), which says nothing of the key; a key that fails to import for any other
 * reason is trusted for nothing, and a checkpoint that names it is refused.
 */
async function importPostQuantumKeys(keys: readonly AuditPublicKey[]): Promise<PostQuantumKeys> {
  const given = keys.flatMap((key) => (key.post_quantum === undefined ? [] : [key.post_quantum]));
  if (given.length === 0) return { kind: 'none', because: 'key' };
  const byId = new Map<string, VerifyingKey>();
  for (const key of given) {
    try {
      byId.set(key.key_id, await importSpki(key.spki_pem, POST_QUANTUM));
    } catch (error) {
      if (error instanceof Error && error.name === 'NotSupportedError')
        return { kind: 'none', because: 'runtime' };
    }
  }
  return { kind: 'keys', byId };
}

async function hashOf(line: Extract<AuditLine, { kind: 'event' }>): Promise<string> {
  // The fields alone, what the service hashed: the line but its kind and the hash itself.
  const bytes = new TextEncoder().encode(canonical({ ...line, kind: undefined, hash: undefined }));
  return hex(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

/** Whether a trusted key, the one the checkpoint names, signed it. */
async function isSigned(
  keys: ReadonlyMap<string, VerifyingKey>,
  checkpoint: AuditCheckpoint,
): Promise<boolean> {
  const key = keys.get(checkpoint.key_id);
  if (key === undefined) return false;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = bytesOfBase64(checkpoint.signature);
  } catch {
    return false;
  }
  return globalThis.crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    signature,
    new Uint8Array(checkpointBytes(checkpoint)),
  );
}

/** Whether a trusted post-quantum key, the one the checkpoint names, signed it. */
async function isPostQuantumSigned(
  keys: ReadonlyMap<string, VerifyingKey>,
  checkpoint: AuditCheckpoint,
): Promise<boolean> {
  const { pq_key_id, pq_signature } = checkpoint;
  if (pq_key_id === undefined || pq_signature === undefined) return false;
  const key = keys.get(pq_key_id);
  if (key === undefined) return false;
  try {
    return await globalThis.crypto.subtle.verify(
      POST_QUANTUM,
      key,
      bytesOfBase64(pq_signature),
      new Uint8Array(pqCheckpointBytes({ ...checkpoint, pq_key_id })),
    );
  } catch {
    return false;
  }
}

function refused(seq: number, reason: string): AuditVerdict {
  return { valid: false, seq, reason };
}

/** The number a line that is no audit line claims, to name it by. */
function claimedSeq(raw: unknown, fallback: number): number {
  const seq = z.object({ seq: z.number() }).safeParse(raw);
  return seq.success ? seq.data.seq : fallback;
}

/**
 * Verifies `lines`, one org's export or pages of it in order, under `keys`: every key the
 * reader trusts, the current one and those before it, since a key's id changes when its key does,
 * each with the post-quantum key beside it (`post_quantum`) where the answer of the key route
 * gives one. With `kept`, a checkpoint from an earlier read, the trail must continue from the
 * event it names.
 */
export async function verifyAuditTrail(
  lines: readonly unknown[],
  keys: AuditPublicKey | readonly AuditPublicKey[],
  kept?: AuditCheckpoint,
): Promise<AuditVerdict> {
  const given: readonly AuditPublicKey[] = Array.isArray(keys) ? keys : [keys];
  const trusted = new Map<string, VerifyingKey>();
  for (const key of given) trusted.set(key.key_id, await importKey(key));
  let postQuantum: Promise<PostQuantumKeys> | null = null;
  /** The numbers of the checkpoints whose second signature was not checked, and why. */
  const unchecked: number[] = [];
  let because: 'runtime' | 'key' = 'key';
  /** Whether a checkpoint's second signature holds, or was not checked, or is not there. */
  const secondSignatureHolds = async (checkpoint: AuditCheckpoint): Promise<boolean> => {
    if (checkpoint.pq_key_id === undefined && checkpoint.pq_signature === undefined) return true;
    postQuantum ??= importPostQuantumKeys(given);
    const keysOfRuntime = await postQuantum;
    if (keysOfRuntime.kind === 'none') {
      unchecked.push(checkpoint.seq);
      because = keysOfRuntime.because;
      return true;
    }
    return isPostQuantumSigned(keysOfRuntime.byId, checkpoint);
  };
  let head = { seq: 0, hash: GENESIS_HASH };
  let org: string | null = null;
  if (kept !== undefined) {
    if (!(await isSigned(trusted, kept)))
      return refused(kept.seq, 'the kept checkpoint is not signed by a trusted key');
    if (!(await secondSignatureHolds(kept)))
      return refused(kept.seq, 'a checkpoint is not signed by a trusted post-quantum key');
    head = { seq: kept.seq, hash: kept.hash };
    org = kept.org_id;
  }
  /** Each event's hash by its number, for the checkpoints that name it. */
  const hashes = new Map<number, string>([[head.seq, head.hash]]);
  const checkpoints: AuditCheckpoint[] = kept === undefined ? [] : [kept];
  for (const raw of lines) {
    const parsed = safeReadAnswer(AuditLine, raw);
    if (!parsed.success || !LINE_KINDS.has(parsed.data.kind))
      return refused(claimedSeq(raw, head.seq + 1), 'a line is not an audit event or checkpoint');
    const line = parsed.data;
    org ??= line.org_id;
    if (line.org_id !== org)
      return refused(line.seq, `a line of org ${line.org_id} is in the trail of ${org}`);
    if (line.kind === 'checkpoint') {
      const checkpoint = readAnswer(AuditCheckpoint, line);
      if (!(await isSigned(trusted, checkpoint)))
        return refused(checkpoint.seq, 'a checkpoint is not signed by a trusted key');
      if (!(await secondSignatureHolds(checkpoint)))
        return refused(checkpoint.seq, 'a checkpoint is not signed by a trusted post-quantum key');
      checkpoints.push(checkpoint);
      continue;
    }
    if (line.seq !== head.seq + 1)
      return refused(line.seq, `event ${line.seq} is where event ${head.seq + 1} should be`);
    if (line.prev_hash !== head.hash)
      return refused(line.seq, `event ${line.seq} does not chain to event ${head.seq}`);
    if ((await hashOf(line)) !== line.hash)
      return refused(line.seq, `event ${line.seq} is not the event its hash was taken of`);
    head = { seq: line.seq, hash: line.hash };
    hashes.set(line.seq, line.hash);
  }
  let vouching: AuditCheckpoint | null = null;
  for (const checkpoint of checkpoints) {
    if (checkpoint.seq > head.seq)
      return refused(
        head.seq + 1,
        `the trail ends at event ${head.seq}; a checkpoint names ${checkpoint.seq}`,
      );
    const hash = hashes.get(checkpoint.seq);
    if (hash !== undefined && hash !== checkpoint.hash)
      return refused(
        checkpoint.seq,
        `event ${checkpoint.seq} is not the event its checkpoint signed`,
      );
    if (checkpoint.seq === head.seq) vouching = checkpoint;
  }
  if (vouching === null)
    return refused(head.seq, `no signed checkpoint names event ${head.seq}, the trail's last`);
  return {
    valid: true,
    head,
    checkpoint: vouching,
    ...(unchecked.length === 0 ? {} : { post_quantum_unchecked: { seqs: unchecked, because } }),
  };
}
