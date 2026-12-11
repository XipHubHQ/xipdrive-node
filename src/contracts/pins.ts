import { z } from 'zod';
import { ByteSize, Instant, Ulid } from './primitives.js';
export const PIN_ADDRESSES_MAX = 20;
export const CONTENT_ID_MAX_CHARS = 128;
export const MULTIADDR_MAX_CHARS = 512;
export const ContentIdText = z
  .string()
  .regex(new RegExp(`^[A-Za-z0-9]{1,${String(CONTENT_ID_MAX_CHARS)}}$`), 'a content ID');
const OwnAddressUrl = z.url({ protocol: /^https$/ });
export const PinOrder = z.strictObject({
  kind: z.literal('pin'),
  publicationId: Ulid,
  orgId: Ulid,
  cid: ContentIdText,
  bytes: ByteSize,
  address: OwnAddressUrl,
});
export type PinOrder = z.infer<typeof PinOrder>;
export const UnpinOrder = z.strictObject({
  kind: z.literal('unpin'),
  publicationId: Ulid,
  orgId: Ulid,
  dueAt: Instant,
});
export type UnpinOrder = z.infer<typeof UnpinOrder>;
export const KeepOrder = z.strictObject({
  kind: z.literal('keep'),
  requestId: Ulid,
  publicationId: Ulid,
  orgId: Ulid,
  cid: ContentIdText,
  bytes: ByteSize,
  address: OwnAddressUrl,
});
export type KeepOrder = z.infer<typeof KeepOrder>;
export const VerifyOrder = z.strictObject({
  kind: z.literal('verify'),
  requestId: Ulid,
  publicationId: Ulid,
  orgId: Ulid,
  cid: ContentIdText,
  bytes: ByteSize,
  url: z.url({ protocol: /^https$/ }),
});
export type VerifyOrder = z.infer<typeof VerifyOrder>;
export const NodeOrder = z.discriminatedUnion('kind', [
  PinOrder,
  UnpinOrder,
  KeepOrder,
  VerifyOrder,
]);
export type NodeOrder = z.infer<typeof NodeOrder>;
export const StoreUsed = z.number().min(0).max(1);
const Answering = { publicationId: Ulid, orgId: Ulid, storeUsed: StoreUsed };
export const PinReport = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('pinned'), ...Answering, cid: ContentIdText }),
  z.strictObject({ kind: z.literal('verified'), ...Answering, cid: ContentIdText }),
  z.strictObject({ kind: z.literal('mismatch'), ...Answering, cid: ContentIdText }),
  z.strictObject({ kind: z.literal('expired'), ...Answering }),
  z.strictObject({ kind: z.literal('full'), ...Answering }),
  z.strictObject({ kind: z.literal('unpinned'), ...Answering, dueAt: Instant }),
]);
export type PinReport = z.infer<typeof PinReport>;
