import { z } from 'zod';
import { nameKey } from './names.js';
import { Instant, Ulid } from './primitives.js';
import type { PublicOperation } from './public-api.js';
import { PublicJobFailure } from './public-errors.js';
import { GivenName } from './public-file-reads.js';
import { ZIP_NAME_DEFAULT } from './transfers.js';
export const ZIP_FILES_MAX = 2000;
export const ZIP_PATH_MAX = 4096;
export const ZIP_FOLDERS_MAX = 64;
function writtenPart(part: string): string {
  let end = part.length;
  while (end > 0 && (part[end - 1] === '.' || part[end - 1] === ' ')) end -= 1;
  return part.slice(0, end);
}
const DRIVE = /^[A-Za-z]:/;
function isPathInZip(path: string): boolean {
  const parts = path.split('/');
  return (
    parts.length <= ZIP_FOLDERS_MAX + 1 &&
    !parts.some((part) => writtenPart(part) === '') &&
    !DRIVE.test(path) &&
    !/\p{Cs}/u.test(path)
  );
}
export const ZipPath = z
  .string()
  .min(1)
  .max(ZIP_PATH_MAX)
  .regex(/^[^\x00-\x1F\x7F-\x9F\\]*$/, 'The path takes no control character or backslash.')
  .refine(isPathInZip, 'The path is not folders split by single slashes and then a file’s name.')
  .describe(
    `Where the file goes in the ZIP: its folders, at most ${ZIP_FOLDERS_MAX}, each followed by \`/\`, then its name. It has no \`/\` at its start or its end, no two together, no part that is only dots and spaces, no backslash or control character, and no drive such as \`C:\` at its start. No path repeats another or is a folder of another, and two that differ only in capitals, in how an accent is typed or in the dots and spaces at the end of a part are the same.`,
  );
const LONG_MARKS = /\p{M}{30}(?=\p{M})/gu;
const JOINER = '\u034F';
const BETWEEN_PARTS = '\u0000';
function pathKey(path: string): string {
  return path
    .split('/')
    .map((part) => nameKey(writtenPart(part).replace(LONG_MARKS, `$&${JOINER}`)))
    .join(BETWEEN_PARTS);
}
function clashingPlaces(paths: readonly string[]): readonly number[] {
  const keyed = paths
    .map((path, place) => ({ place, key: pathKey(path) }))
    .sort((one, other) =>
      one.key === other.key ? other.place - one.place : one.key < other.key ? -1 : 1,
    );
  return keyed
    .filter(({ key }, at) => {
      const next = keyed[at + 1]?.key;
      return next === key || next?.startsWith(`${key}${BETWEEN_PARTS}`) === true;
    })
    .map(({ place }) => place)
    .sort((one, other) => one - other);
}
export const ApiZipFile = z.strictObject({ id: Ulid.describe("The file's id."), path: ZipPath });
export type ApiZipFile = z.infer<typeof ApiZipFile>;
export const ApiCreateZip = z.strictObject({
  name: GivenName.optional().describe(
    `The name the browser saves the ZIP under; \`${ZIP_NAME_DEFAULT}\` unless given.`,
  ),
  files: z
    .array(ApiZipFile)
    .min(1)
    .max(ZIP_FILES_MAX)
    .superRefine((files, context) => {
      for (const place of clashingPlaces(files.map(({ path }) => path)))
        context.addIssue({
          code: 'custom',
          path: [place, 'path'],
          message: 'The path repeats another, or is a folder of another.',
        });
    })
    .describe(
      'The files, each at its newest version. The same file may be given twice, under two paths, and each counts.',
    ),
  acknowledge_unscannable: z
    .boolean()
    .optional()
    .describe(
      'true to put in the files the virus scanner could not check, its warning acknowledged.',
    ),
});
export type ApiCreateZip = z.infer<typeof ApiCreateZip>;
export const ZIP_LEFT_OUT_CODES = [
  'unscanned',
  'infected',
  'unscannable',
  'closed',
  'resource_not_found',
] as const;
export const ZipLeftOutCode = z.enum(ZIP_LEFT_OUT_CODES);
export type ZipLeftOutCode = z.infer<typeof ZipLeftOutCode>;
export const ApiZipLeftOut = z.object({
  id: Ulid,
  code: ZipLeftOutCode.describe(
    [
      'Why it was left out:',
      '- `unscanned`: the virus scanner has not checked it yet.',
      '- `infected`: the virus scanner found it infected.',
      '- `unscannable`: the virus scanner could not check it, and the request did not acknowledge it.',
      '- `closed`: nobody can ever open it.',
      '- `resource_not_found`: the key can download no such file.',
    ].join('\n'),
  ),
});
export type ApiZipLeftOut = z.infer<typeof ApiZipLeftOut>;
export const ApiZipStatus = z.enum(['processing', 'completed', 'failed']);
export type ApiZipStatus = z.infer<typeof ApiZipStatus>;
export const ApiZip = z.object({
  id: Ulid,
  status: ApiZipStatus,
  created_at: Instant,
  completed_at: Instant.nullable().describe('When it was made; null while it has not been.'),
  url: z
    .url()
    .nullable()
    .describe('Once `completed`, the address that saves it, with no key; null before.'),
  expires_at: Instant.nullable().describe(
    'When `url` and the ZIP end, 15 minutes after it was made; null while it has not been.',
  ),
  left_out: z
    .array(ApiZipLeftOut)
    .max(ZIP_FILES_MAX)
    .describe('Each file left out, once; empty while `processing`, and final from then on.'),
  failure: PublicJobFailure.nullable(),
});
export type ApiZip = z.infer<typeof ApiZip>;
const ZIP_ID = '01JCBA3D4E5F6G7H8J9K0M1N2P';
const FILE_ID = '01JCB6S8E9F0G1H2J3K4M5N6P7';
const OTHER_ID = '01JCB8H1J2K3M4N5P6Q7R8S9T0';
export const ZIP_OPERATIONS = [
  {
    id: 'createZip',
    method: 'post',
    path: '/zips',
    scope: 'files',
    summary: 'Make a ZIP of a list of files',
    description:
      'Asks for a ZIP of up to 2,000 files and 10 GiB, each file at the path you give, and answers `202` with the ZIP, `processing`. Its files are stored, not compressed. A file that cannot go in is left out and named in `left_out`, and the others still go in. Each file needs a key given it as a downloader. A refusal is kept under its `Idempotency-Key`, so after `too_many_jobs`, with three ZIPs or imports of the key still running, ask again with a new one.',
    body: {
      schema: ApiCreateZip,
      example: {
        name: 'Smith family.zip',
        files: [
          { id: FILE_ID, path: 'Taxes/2025/W-2.pdf' },
          { id: OTHER_ID, path: 'Taxes/2025/1099.pdf' },
        ],
      },
    },
    answer: {
      kind: 'json',
      schema: ApiZip,
      example: {
        id: ZIP_ID,
        status: 'processing',
        created_at: '2026-11-02T14:05:09.123Z',
        completed_at: null,
        url: null,
        expires_at: null,
        left_out: [],
        failure: null,
      },
      accepted: `/zips/${ZIP_ID}`,
    },
    refusals: ['transfer_too_large', 'key_unavailable', 'too_many_jobs'],
    answerAt: { '422': 'ZipRefused' },
  },
  {
    id: 'getZip',
    method: 'get',
    path: '/zips/{zip_id}',
    scope: 'files',
    summary: 'Read a ZIP',
    description:
      'The ZIP as it stands: ask every second or two until `status` is no longer `processing`. Once it is `completed`, `url` saves it with no key until `expires_at`, 15 minutes after it was made, when the ZIP ends too. It ends at once when a file in it is erased. It answers `404` once a file in it has parts blacked out, and to a key that may no longer download one. A ZIP that `failed` says why in `failure`: after any code but `zip_empty` and `transfer_too_large`, ask for it again.',
    answer: {
      kind: 'json',
      schema: ApiZip,
      example: {
        id: ZIP_ID,
        status: 'completed',
        created_at: '2026-11-02T14:05:09.123Z',
        completed_at: '2026-11-02T14:05:12.456Z',
        url: `https://content.example/${ZIP_ID}?signature=…`,
        expires_at: '2026-11-02T14:20:12.456Z',
        left_out: [{ id: OTHER_ID, code: 'unscanned' }],
        failure: null,
      },
    },
    refusals: ['resource_not_found', 'key_unavailable'],
    answerAt: { '422': 'KeyUnavailable' },
  },
] as const satisfies readonly PublicOperation[];
