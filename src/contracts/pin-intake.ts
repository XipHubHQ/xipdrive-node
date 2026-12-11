import { z } from 'zod';
import { ContentIdText, MULTIADDR_MAX_CHARS, PIN_ADDRESSES_MAX, StoreUsed } from './pins.js';
import { ByteSize, Ulid } from './primitives.js';
import { PartEtag, PartNumber } from './transfers.js';
export const Multiaddr = z
  .string()
  .max(MULTIADDR_MAX_CHARS)
  .regex(/^\/[!-~]+$/, 'a multiaddr');
export type Multiaddr = z.infer<typeof Multiaddr>;
const Asked = { requestId: Ulid, orgId: Ulid };
export const FetchOrder = z.strictObject({
  kind: z.literal('fetch'),
  ...Asked,
  cid: ContentIdText,
  origins: z.array(Multiaddr).max(PIN_ADDRESSES_MAX),
  maxBytes: ByteSize,
});
export type FetchOrder = z.infer<typeof FetchOrder>;
export const SendOrder = z.strictObject({
  kind: z.literal('send'),
  ...Asked,
  bytes: ByteSize,
  partBytes: z.number().int().positive(),
  parts: z
    .array(z.strictObject({ partNumber: PartNumber, url: z.url({ protocol: /^https$/ }) }))
    .min(1),
});
export type SendOrder = z.infer<typeof SendOrder>;
export const DiscardOrder = z.strictObject({ kind: z.literal('discard'), ...Asked });
export type DiscardOrder = z.infer<typeof DiscardOrder>;
export const IntakeOrder = z.discriminatedUnion('kind', [FetchOrder, SendOrder, DiscardOrder]);
export type IntakeOrder = z.infer<typeof IntakeOrder>;
export const UNFETCHED = ['unfound', 'not_a_file', 'too_large', 'full', 'structure'] as const;
export type Unfetched = (typeof UNFETCHED)[number];
export const UNSENT = ['expired', 'lost'] as const;
export type Unsent = (typeof UNSENT)[number];
const Answering = { ...Asked, storeUsed: StoreUsed };
export const IntakeReport = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('hello'),
    delegates: z.array(Multiaddr).min(1).max(PIN_ADDRESSES_MAX),
    storeUsed: StoreUsed,
  }),
  z.strictObject({ kind: z.literal('fetched'), ...Answering, bytes: ByteSize }),
  z.strictObject({ kind: z.literal('unfetched'), ...Answering, why: z.enum(UNFETCHED) }),
  z.strictObject({
    kind: z.literal('sent'),
    ...Answering,
    parts: z.array(z.strictObject({ partNumber: PartNumber, etag: PartEtag })).min(1),
  }),
  z.strictObject({ kind: z.literal('unsent'), ...Answering, why: z.enum(UNSENT) }),
  z.strictObject({ kind: z.literal('discarded'), ...Answering }),
  z.strictObject({ kind: z.literal('lost'), ...Answering, publicationId: Ulid }),
]);
export type IntakeReport = z.infer<typeof IntakeReport>;
