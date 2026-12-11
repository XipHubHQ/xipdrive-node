/**
 * An audit trail verified with public keys alone, by WebCrypto, so a
 * browser, a host or an auditor's script checks it the same way. Each event must follow the one
 * before: numbered next, chained to its hash, and hashed over its own fields. The hashes alone
 * prove nothing, since anyone can recompute them: the trail holds only when a checkpoint signed by
 * a trusted key names its last event, by its hash. Every other checkpoint must name an event the
 * trail holds; one naming an event past the trail's end means the trail was cut short. A
 * checkpoint kept from an earlier read anchors the trail where it resumes, so a reader verifies
 * page after page, keeping each page's checkpoint for the next.
 */
import {
  AuditCheckpoint,
  AuditEvent,
  AuditFields,
  AuditLine,
  canonical,
  checkpointBytes,
  GENESIS_HASH,
  type AuditPublicKey,
} from '../contracts/index.js';
import { z } from 'zod';

export type AuditVerdict =
  | {
      readonly valid: true;
      readonly head: { readonly seq: number; readonly hash: string };
      /** The signed checkpoint that vouches for the head: keep it to verify the next page from. */
      readonly checkpoint: AuditCheckpoint;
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

async function importKey(publicKey: AuditPublicKey): Promise<VerifyingKey> {
  const body = publicKey.spki_pem
    .replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '')
    .replace(/\s/g, '');
  return globalThis.crypto.subtle.importKey(
    'spki',
    bytesOfBase64(body),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
}

async function hashOf(event: AuditEvent): Promise<string> {
  // The fields alone, the hash stripped: what the service hashed.
  const bytes = new TextEncoder().encode(canonical(AuditFields.parse(event)));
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
 * reader trusts, the current one and those before it, since a key's id changes when its key does.
 * With `kept`, a checkpoint from an earlier read, the trail must continue from the event it names.
 */
export async function verifyAuditTrail(
  lines: readonly unknown[],
  keys: AuditPublicKey | readonly AuditPublicKey[],
  kept?: AuditCheckpoint,
): Promise<AuditVerdict> {
  const trusted = new Map<string, VerifyingKey>();
  for (const key of Array.isArray(keys) ? keys : [keys])
    trusted.set(key.key_id, await importKey(key));
  let head = { seq: 0, hash: GENESIS_HASH };
  let org: string | null = null;
  if (kept !== undefined) {
    if (!(await isSigned(trusted, kept)))
      return refused(kept.seq, 'the kept checkpoint is not signed by a trusted key');
    head = { seq: kept.seq, hash: kept.hash };
    org = kept.org_id;
  }
  /** Each event's hash by its number, for the checkpoints that name it. */
  const hashes = new Map<number, string>([[head.seq, head.hash]]);
  const checkpoints: AuditCheckpoint[] = kept === undefined ? [] : [kept];
  for (const raw of lines) {
    const parsed = AuditLine.safeParse(raw);
    if (!parsed.success)
      return refused(claimedSeq(raw, head.seq + 1), 'a line is not an audit event or checkpoint');
    const line = parsed.data;
    org ??= line.org_id;
    if (line.org_id !== org)
      return refused(line.seq, `a line of org ${line.org_id} is in the trail of ${org}`);
    if (line.kind === 'checkpoint') {
      const checkpoint = AuditCheckpoint.parse(line);
      if (!(await isSigned(trusted, checkpoint)))
        return refused(checkpoint.seq, 'a checkpoint is not signed by a trusted key');
      checkpoints.push(checkpoint);
      continue;
    }
    const event = AuditEvent.parse(line);
    if (event.seq !== head.seq + 1)
      return refused(event.seq, `event ${event.seq} is where event ${head.seq + 1} should be`);
    if (event.prev_hash !== head.hash)
      return refused(event.seq, `event ${event.seq} does not chain to event ${head.seq}`);
    if ((await hashOf(event)) !== event.hash)
      return refused(event.seq, `event ${event.seq} is not the event its hash was taken of`);
    head = { seq: event.seq, hash: event.hash };
    hashes.set(event.seq, event.hash);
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
  return { valid: true, head, checkpoint: vouching };
}
