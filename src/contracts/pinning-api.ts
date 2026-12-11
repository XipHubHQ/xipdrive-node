import { z } from 'zod';
import { Multiaddr } from './pin-intake.js';
import { CONTENT_ID_MAX_CHARS, PIN_ADDRESSES_MAX } from './pins.js';
import { Instant, Ulid } from './primitives.js';
export const PINNING_STATUSES = ['queued', 'pinning', 'pinned', 'failed'] as const;
export const PinningStatus = z.enum(PINNING_STATUSES);
export type PinningStatus = z.infer<typeof PinningStatus>;
export const PIN_NAME_MATCHES = ['exact', 'iexact', 'partial', 'ipartial'] as const;
export type PinNameMatch = (typeof PIN_NAME_MATCHES)[number];
export const PIN_NAME_MAX = 255;
export const PIN_META_MAX = 1000;
export const PIN_CIDS_MAX = 10;
export const PIN_PAGE_DEFAULT = 10;
export const PIN_PAGE_MAX = 1000;
const withinMeta = (meta: Record<string, string>): boolean =>
  Object.keys(meta).length <= PIN_META_MAX;
export const PinMeta = z
  .record(z.string(), z.string())
  .refine(withinMeta, `at most ${PIN_META_MAX} members`);
export type PinMeta = z.infer<typeof PinMeta>;
export const PIN_FAILURE_REASONS = [
  'NOT_A_FILE',
  'PUBLISH_TOO_LARGE',
  'CONTENT_NOT_CLEAN',
  'STRUCTURE_NOT_PUBLISHED',
  'INSUFFICIENT_FUNDS',
  'SHARING_POLICY',
  'HELD',
  'PUBLISH_UNDER_TEAM_KEY',
  'PUBLISHING_UNAVAILABLE',
  'INSUFFICIENT_SCOPE',
  'NOT_FOUND',
  'UPLOAD_TOO_LARGE',
  'UPLOAD_INCOMPLETE',
  'UPLOAD_MISMATCH',
  'UPLOAD_NOT_RECEIVING',
] as const;
export const PIN_FAILURE_REASONS_TEXT = PIN_FAILURE_REASONS.map((reason) => `\`${reason}\``).join(
  ', ',
);
export const PinningPin = z.strictObject({
  cid: z
    .string()
    .min(1)
    .max(CONTENT_ID_MAX_CHARS)
    .describe('The content ID to pin: one file, recursively.'),
  name: z.string().max(PIN_NAME_MAX).optional(),
  origins: z
    .array(Multiaddr)
    .max(PIN_ADDRESSES_MAX)
    .optional()
    .describe('Addresses of nodes that hold the content, which are asked first.'),
  meta: PinMeta.optional(),
});
export type PinningPin = z.infer<typeof PinningPin>;
export const PinningRequest = z.object({
  requestid: Ulid,
  status: PinningStatus,
  created: Instant,
  pin: PinningPin,
  delegates: z
    .array(Multiaddr)
    .min(1)
    .max(PIN_ADDRESSES_MAX)
    .describe('Addresses to connect to, so that the content is found sooner.'),
  info: z
    .object({
      status_details: z
        .string()
        .describe(`Of a failed request, the code of why: one of ${PIN_FAILURE_REASONS_TEXT}.`),
    })
    .optional(),
});
export type PinningRequest = z.infer<typeof PinningRequest>;
export const PinningResults = z.object({
  count: z.number().int().nonnegative(),
  results: z.array(PinningRequest).max(PIN_PAGE_MAX),
});
export type PinningResults = z.infer<typeof PinningResults>;
export const PinningError = z.object({
  error: z.object({ reason: z.string() }),
});
export type PinningError = z.infer<typeof PinningError>;
const listed = (value: string): string[] => value.split(',').filter((one) => one !== '');
function metaOf(value: string, context: z.RefinementCtx): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    context.addIssue({ code: 'custom', message: 'a JSON object of strings' });
    return z.NEVER;
  }
}
export const PinningQuery = z.strictObject({
  cid: z
    .string()
    .transform(listed)
    .pipe(z.array(z.string().max(CONTENT_ID_MAX_CHARS)).max(PIN_CIDS_MAX))
    .optional()
    .describe(`Up to ${PIN_CIDS_MAX} content IDs, comma-separated.`),
  name: z.string().max(PIN_NAME_MAX).optional().describe('The name to match.'),
  match: z.enum(PIN_NAME_MATCHES).default('exact').describe('How `name` is matched.'),
  status: z
    .string()
    .default('pinned')
    .transform(listed)
    .pipe(z.array(PinningStatus).min(1))
    .describe('Statuses, comma-separated.'),
  before: z.iso.datetime({ offset: true }).optional().describe('Created before this instant.'),
  after: z.iso.datetime({ offset: true }).optional().describe('Created after this instant.'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PIN_PAGE_MAX)
    .default(PIN_PAGE_DEFAULT)
    .describe('The most results a page holds.'),
  meta: z
    .string()
    .transform(metaOf)
    .pipe(PinMeta)
    .optional()
    .describe('A JSON object whose pairs a result’s `meta` must all hold.'),
});
export type PinningQuery = z.infer<typeof PinningQuery>;
const EXAMPLE_PIN: PinningPin = {
  cid: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
  name: 'report.pdf',
};
const EXAMPLE_REQUEST: PinningRequest = {
  requestid: '01JCB7A1B2C3D4E5F6G7H8J9K0',
  status: 'queued',
  created: '2026-12-10T17:00:00.000Z',
  pin: EXAMPLE_PIN,
  delegates: ['/ip4/203.0.113.7/tcp/4002/p2p/12D3KooWExampleIntakePeer'],
};
export interface PinningOperation {
  readonly id: string;
  readonly method: 'get' | 'post' | 'delete';
  readonly path: '/pins' | '/pins/{requestid}';
  readonly summary: string;
  readonly status: 200 | 202;
  readonly query?: z.ZodType;
  readonly body?: {
    readonly schema: z.ZodType;
    readonly example: unknown;
  };
  readonly answer?: {
    readonly schema: z.ZodType;
    readonly example: unknown;
  };
}
export const PINNING_OPERATIONS: readonly PinningOperation[] = [
  {
    id: 'listPins',
    method: 'get',
    path: '/pins',
    summary: 'List the key’s pin requests',
    status: 200,
    query: PinningQuery,
    answer: { schema: PinningResults, example: { count: 1, results: [EXAMPLE_REQUEST] } },
  },
  {
    id: 'addPin',
    method: 'post',
    path: '/pins',
    summary: 'Pin a content ID',
    status: 202,
    body: { schema: PinningPin, example: EXAMPLE_PIN },
    answer: { schema: PinningRequest, example: EXAMPLE_REQUEST },
  },
  {
    id: 'getPin',
    method: 'get',
    path: '/pins/{requestid}',
    summary: 'Get a pin request',
    status: 200,
    answer: { schema: PinningRequest, example: EXAMPLE_REQUEST },
  },
  {
    id: 'replacePin',
    method: 'post',
    path: '/pins/{requestid}',
    summary: 'Replace a pin request',
    status: 202,
    body: { schema: PinningPin, example: EXAMPLE_PIN },
    answer: { schema: PinningRequest, example: EXAMPLE_REQUEST },
  },
  {
    id: 'removePin',
    method: 'delete',
    path: '/pins/{requestid}',
    summary: 'Remove a pin request',
    status: 202,
  },
];
