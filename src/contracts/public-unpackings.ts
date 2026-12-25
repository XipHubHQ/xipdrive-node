import { z } from 'zod';
import { ByteSize, Instant, Ulid } from './primitives.js';
import type { PublicOperation } from './public-api.js';
import { PublicJobFailure } from './public-errors.js';
import { listPage, ListQuery } from './public-lists.js';
export const UnpackApiFile = z.strictObject({
  max_size_bytes: ByteSize.min(1)
    .optional()
    .describe(
      'The most bytes the files may hold together, such as the room your client has left. A zip whose files declare more makes none, and fails with `storage_full`.',
    ),
});
export type UnpackApiFile = z.infer<typeof UnpackApiFile>;
export const ApiUnpackedFile = z.object({
  id: Ulid,
  path: z.string().describe("The file's path in the zip, its folders split by `/`."),
  size_bytes: ByteSize,
});
export type ApiUnpackedFile = z.infer<typeof ApiUnpackedFile>;
export const ApiUnpackedFiles = listPage(ApiUnpackedFile);
export type ApiUnpackedFiles = z.infer<typeof ApiUnpackedFiles>;
export const ApiUnpackingStatus = z.enum(['processing', 'completed', 'failed']);
export type ApiUnpackingStatus = z.infer<typeof ApiUnpackingStatus>;
export const ApiUnpacking = z.object({
  id: Ulid,
  file_id: Ulid.describe('The zip.'),
  status: ApiUnpackingStatus,
  created_at: Instant,
  completed_at: Instant.nullable().describe(
    'When it completed or failed; null while it is processing.',
  ),
  files: ApiUnpackedFiles.describe(
    'The files made. Read them once `status` has settled. A file erased since is no longer listed, and its cursor still works.',
  ),
  failure: PublicJobFailure.nullable(),
});
export type ApiUnpacking = z.infer<typeof ApiUnpacking>;
const UNPACKING_ID = '01JCBA3D4E5F6G7H8J9K0M1N2P';
const ZIP_ID = '01JCBA2C3D4E5F6G7H8J9K0M1N';
const EXAMPLE_ASKED: ApiUnpacking = {
  id: UNPACKING_ID,
  file_id: ZIP_ID,
  status: 'processing',
  created_at: '2026-11-02T14:05:09.123Z',
  completed_at: null,
  files: { data: [], has_more: false, next_cursor: null, previous_cursor: null },
  failure: null,
};
export const UNPACKING_OPERATIONS = [
  {
    id: 'unpackFile',
    method: 'post',
    path: '/files/{file_id}/unpack',
    scope: 'files',
    summary: 'Take a zip apart into files',
    description:
      "Asks for each file in a zip to be made a file of its own, and answers `202` with the unpacking. No folder is made: each new file goes at the root of the key's space, or in the key's folder, under its own ID, and the unpacking lists its ID, its path in the zip and its size. A folder with nothing in it is not listed, and what a Mac or Windows adds to a zip by itself is left out. A zip holds at most 2,000 files and folders, and 10 GiB once unpacked. The unpacking waits for the zip's virus check, then checks the whole zip before it makes a file. Each new file has a virus check of its own.",
    body: { schema: UnpackApiFile, example: { max_size_bytes: 5368709120 } },
    answer: {
      kind: 'json',
      schema: ApiUnpacking,
      example: EXAMPLE_ASKED,
      accepted: `/unpackings/${UNPACKING_ID}`,
    },
    refusals: [
      'resource_not_found',
      'content_not_clean',
      'key_unavailable',
      'too_many_jobs',
      'subscription_required',
    ],
    answerAt: { '422': 'ImportRefused' },
  },
  {
    id: 'getUnpacking',
    method: 'get',
    path: '/unpackings/{unpacking_id}',
    scope: 'files',
    summary: 'Read an unpacking',
    description:
      "The key's own unpacking as it stands, with the files it made, a page at a time. Ask every few seconds until `status` is no longer `processing`. The files a `failed` one lists were made, and stay. It can be read for 24 hours after it completes or fails, and doesn't need the zip, which you may erase once `status` has settled.",
    query: ListQuery,
    answer: {
      kind: 'json',
      schema: ApiUnpacking,
      example: {
        ...EXAMPLE_ASKED,
        status: 'completed',
        completed_at: '2026-11-02T14:05:41.870Z',
        files: {
          data: [
            {
              id: '01JCBA4E5F6G7H8J9K0M1N2P3Q',
              path: 'Taxes/2025/W-2.pdf',
              size_bytes: 482113,
            },
          ],
          has_more: false,
          next_cursor: null,
          previous_cursor:
            'WyJ1bnBhY2tpbmc6MDFKQ0JBM0Q0RTVGNkc3SDhKOUswTTFOMlAiLCIwMUpDQkE0RTVGNkc3SDhKOUswTTFOMlAzUSJd',
        },
      } satisfies ApiUnpacking,
    },
    refusals: ['resource_not_found'],
  },
] as const satisfies readonly PublicOperation[];
