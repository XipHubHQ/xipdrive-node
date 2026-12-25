import { z } from 'zod';
import { MediaType, TransferUrl, Ulid } from './primitives.js';
import type { PublicOperation } from './public-api.js';
import { PublicApiError } from './public-errors.js';
import { ApiItem } from './public-items.js';
import { PAGE_TEXT_MAX, PageNumber, TEXT_MAX } from './renditions.js';
import { SEARCH_WORDS_MAX, SNIPPET_MAX } from './search.js';
import { ScanVerdict, WordsState } from './versions.js';
export const BATCH_READ_MAX = 100;
export const FILE_SEARCH_IDS_MAX = 2000;
export const FILE_SEARCH_QUERIES_MAX = 5;
export const FILE_SEARCH_RESULTS_MAX = 10;
export const FILE_SEARCH_PER_MINUTE = 120;
export const GIVEN_NAME_MAX = 255;
export const GivenName = z
  .string()
  .min(1)
  .max(GIVEN_NAME_MAX)
  .regex(/^[^\x00-\x1F\x7F-\x9F/\\]*$/, 'The name takes no control character, slash or backslash.')
  .refine((name) => !/\p{Cs}/u.test(name), 'The name holds half of a two-part character.')
  .describe(
    'The name to save or show the file under, kept nowhere. A computer opens a saved file by its ending, so keep the real one.',
  );
export const ApiBatchRead = z.strictObject({
  ids: z
    .array(Ulid)
    .min(1)
    .max(BATCH_READ_MAX)
    .describe('The ids of the files; each is answered in its place.'),
});
export type ApiBatchRead = z.infer<typeof ApiBatchRead>;
export const ApiPicturedFile = ApiItem.extend({
  thumbnail: TransferUrl.nullable().describe(
    'A signed address of its small picture, a WebP at most 640 pixels on its long side, which works for 15 minutes with no key; none where it has none, is not clean, or the key may not download it.',
  ),
  rendering: z
    .boolean()
    .describe(
      'True while its small picture is being drawn: ask again for a few minutes at most. A file not checked yet gets its picture once it is found clean. On a clean file, `thumbnail` null and `rendering` false mean it gets none.',
    ),
});
export type ApiPicturedFile = z.infer<typeof ApiPicturedFile>;
export const ApiBatchReadResult = z.discriminatedUnion('status', [
  z.object({
    index: z.number().int().nonnegative(),
    status: z.literal('succeeded'),
    data: ApiPicturedFile,
  }),
  z.object({
    index: z.number().int().nonnegative(),
    status: z.literal('failed'),
    error: PublicApiError.shape.error,
  }),
]);
export type ApiBatchReadResult = z.infer<typeof ApiBatchReadResult>;
export const ApiBatchReadAnswer = z.object({
  succeeded: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  results: z.array(ApiBatchReadResult).max(BATCH_READ_MAX),
});
export type ApiBatchReadAnswer = z.infer<typeof ApiBatchReadAnswer>;
export const ApiSearchFiles = z.strictObject({
  ids: z
    .array(Ulid)
    .min(1)
    .max(FILE_SEARCH_IDS_MAX)
    .describe('The ids of the files to look in; one sent twice counts once.'),
  queries: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(SEARCH_WORDS_MAX)
        .refine((query) => !query.includes('\u0000')),
    )
    .min(1)
    .max(FILE_SEARCH_QUERIES_MAX)
    .describe(
      'Each a word or a few. A file fits where one of its pages holds every word of one of them, in any order, whether in capitals or not. Each is read as plain words, so a quote, `OR` or a minus sign means nothing.',
    ),
});
export type ApiSearchFiles = z.infer<typeof ApiSearchFiles>;
export const ApiFoundFile = z.object({
  id: Ulid,
  page: z.number().int().min(1).describe("The file's best page for the words, counted from 1."),
  snippet: z
    .string()
    .min(1)
    .max(SNIPPET_MAX)
    .nullable()
    .describe('The words around the match on that page.'),
});
export type ApiFoundFile = z.infer<typeof ApiFoundFile>;
export const ApiSearchFilesAnswer = z.object({
  results: z.array(ApiFoundFile).max(FILE_SEARCH_RESULTS_MAX),
  searched: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "Files looked in whose reading is over. A page that couldn't be read isn't looked in, and no count tells it.",
    ),
  not_ready: z
    .number()
    .int()
    .nonnegative()
    .describe(
      'Files still being checked or read, or whose words are out of reach for now. One being read is looked in as far as its words go, so a result may name it. Ask again later.',
    ),
  without_words: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "Files with none to look in: read and found with none, couldn't be read, of a kind that's never read, or waited for longer than a day.",
    ),
  not_found: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "Ids the key reaches no file by: another team's, deleted, in the trash, no file at all, or one it may not download.",
    ),
});
export type ApiSearchFilesAnswer = z.infer<typeof ApiSearchFilesAnswer>;
export const ApiSignDownload = z.strictObject({
  name: GivenName.optional(),
  acknowledge_unscannable: z
    .boolean()
    .optional()
    .describe(
      'true to download a file the virus scanner could not check, its warning acknowledged.',
    ),
});
export type ApiSignDownload = z.infer<typeof ApiSignDownload>;
export const ApiSignPreview = z.strictObject({ name: GivenName.optional() });
export type ApiSignPreview = z.infer<typeof ApiSignPreview>;
export const ApiSignedPreview = TransferUrl.extend({ media_type: MediaType });
export type ApiSignedPreview = z.infer<typeof ApiSignedPreview>;
export const READ_WORDS_MAX = 100000;
export const READ_WORDS_PAGES_MAX = 500;
export const ApiReadWords = z.strictObject({
  from_page: PageNumber.optional().describe(
    'The page to begin at, counted from 1; 1 unless given.',
  ),
  from_offset: z
    .number()
    .int()
    .min(0)
    .max(PAGE_TEXT_MAX)
    .optional()
    .describe(
      "How much of that page was given already, in UTF-16 units, as JavaScript's `length` counts; 0 unless given.",
    ),
  max_characters: z
    .number()
    .int()
    .min(1)
    .max(READ_WORDS_MAX)
    .optional()
    .describe(
      `The most to give, in the same units; ${PAGE_TEXT_MAX.toLocaleString('en-US')} unless given, which holds any one page whole.`,
    ),
});
export type ApiReadWords = z.infer<typeof ApiReadWords>;
export const ApiFileWords = z.object({
  version_id: Ulid.describe(
    "The file's version this was read from, the current one as it was asked: where it differs from an earlier answer's, the file was saved over between them.",
  ),
  pages: z
    .array(z.object({ page: PageNumber, text: z.string().nullable() }))
    .max(READ_WORDS_PAGES_MAX)
    .describe(
      `The pages in order, at most ${READ_WORDS_PAGES_MAX} in one answer, each with its words or the part of them asked for. \`text\` is null where the page isn't in yet, couldn't be read or is never read, and empty only where the page was read and holds nothing.`,
    ),
  next: z
    .strictObject({ from_page: PageNumber, from_offset: z.number().int().nonnegative() })
    .nullable()
    .describe('Where the words go on, to send back as it stands; null at the end.'),
  page_count: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe("How many pages there are; null while that isn't known and where there are none."),
  words: WordsState.describe(
    "What became of the file's words: `ready`, it has words; `reading`, they are not all read yet; `none`, it was read, and no words were found in it; `failed`, they could not be read; `never`, a file of its kind or size, or with its scan's verdict, isn't read.",
  ),
  truncated: z
    .boolean()
    .describe(
      `True where the words stop before the file does: a page holds at most ${PAGE_TEXT_MAX.toLocaleString('en-US')} characters, a file ${TEXT_MAX.toLocaleString('en-US')} across its pages, and a scan is read to its 1,000th page.`,
    ),
  scan: ScanVerdict.describe(
    "The file's virus check, as a batch read gives it: words are given only of a clean file.",
  ),
});
export type ApiFileWords = z.infer<typeof ApiFileWords>;
export const ApiSignPage = z.strictObject({
  page: PageNumber.optional().describe('The page, counted from 1; 1 unless given.'),
});
export type ApiSignPage = z.infer<typeof ApiSignPage>;
export const ApiSignedPage = z.object({
  version_id: Ulid.describe("The file's version the page is of, named as `read-words` names it."),
  picture: TransferUrl.nullable().describe(
    'A signed address of the page as a picture, a WebP at most 2,048 pixels on its long side, which works for 5 minutes with no key; null where there is none yet or at all.',
  ),
  rendering: z.boolean().describe('True while the page is on its way, so ask again.'),
  retry_after_seconds: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe('How long to wait before asking again; null where nothing is on its way.'),
  page_count: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe("How many pages there are; null while that isn't known and where there are none."),
  scan: ScanVerdict.describe(
    "The file's virus check, as a batch read gives it: a picture is given only of a clean file.",
  ),
});
export type ApiSignedPage = z.infer<typeof ApiSignedPage>;
const FILE_ID = '01JCB6S8E9F0G1H2J3K4M5N6P7';
const OTHER_ID = '01JCB8H1J2K3M4N5P6Q7R8S9T0';
const ADDRESS = {
  url: 'https://content.example/01JCB6S8E9F0G1H2J3K4M5N6P7?signature=…',
  expires_at: '2026-11-02T14:20:09.123Z',
};
const EXAMPLE_SEARCH_ANSWER: ApiSearchFilesAnswer = {
  results: [
    {
      id: FILE_ID,
      page: 3,
      snippet: 'either party may end it on a notice period of ninety days',
    },
  ],
  searched: 1,
  not_ready: 0,
  without_words: 0,
  not_found: 1,
};
const EXAMPLE_BATCH_ANSWER: ApiBatchReadAnswer = {
  succeeded: 1,
  failed: 1,
  results: [
    {
      index: 0,
      status: 'succeeded',
      data: {
        id: FILE_ID,
        type: 'file',
        space_id: '01JCB6Q2T7V8W9X0Y1Z2A3B4C5',
        parent_id: null,
        name: 'Q3 board pack.pdf',
        created_at: '2026-11-02T14:05:09.123Z',
        size_bytes: 2483117,
        media_type: 'application/pdf',
        doc_type: null,
        scan: 'clean',
        thumbnail: ADDRESS,
        rendering: false,
      },
    },
    {
      index: 1,
      status: 'failed',
      error: {
        code: 'resource_not_found',
        details: [],
        request_id: '01JCB8J2K3M4N5P6Q7R8S9T0V1',
        doc_url: 'https://developer.xipdrive.com/docs/api/#error-NotFound',
      },
    },
  ],
};
const VERSION_ID = '01JCB9K3M4N5P6Q7R8S9T0V1W2';
const EXAMPLE_WORDS: ApiFileWords = {
  version_id: VERSION_ID,
  pages: [
    { page: 1, text: 'Dear parents, the trip leaves at 8:15 …' },
    { page: 2, text: null },
  ],
  next: null,
  page_count: 2,
  words: 'reading',
  truncated: false,
  scan: 'clean',
};
const EXAMPLE_PAGE: ApiSignedPage = {
  version_id: VERSION_ID,
  picture: null,
  rendering: true,
  retry_after_seconds: 2,
  page_count: 45,
  scan: 'clean',
};
export const FILE_READ_OPERATIONS = [
  {
    id: 'batchReadFiles',
    method: 'post',
    keyless: true,
    path: '/files/batch-read',
    scope: 'files',
    summary: 'Read up to 100 files at once',
    description:
      "Each file's details, virus check and small picture, one result for each id, in the order sent. An id that names no file the key reaches out of the trash fails with `resource_not_found`, and the others are still answered.",
    body: { schema: ApiBatchRead, example: { ids: [FILE_ID, OTHER_ID] } },
    answer: { kind: 'json', schema: ApiBatchReadAnswer, example: EXAMPLE_BATCH_ANSWER },
  },
  {
    id: 'searchFiles',
    method: 'post',
    keyless: true,
    path: '/files/search',
    scope: 'files',
    summary: 'Search up to 2,000 files by their words',
    description: `Which of the files named hold some words, at most ten, the best match by their text first, each with its best page and the words around the match. A file fits where one page holds every word of one query. A number after a slash stays joined to what stands before it, as in 12/31/2026 or Q4/2026. It looks only in files the key may download, and tells how many of those named it couldn't look in. The words travel in the body and are kept nowhere. A search that would take longer than a few seconds is given up as \`service_unavailable\`. A team may search ${String(FILE_SEARCH_PER_MINUTE)} times a minute, across all its keys.`,
    body: {
      schema: ApiSearchFiles,
      example: { ids: [FILE_ID, OTHER_ID], queries: ['notice period', 'renewal terms'] },
    },
    answer: { kind: 'json', schema: ApiSearchFilesAnswer, example: EXAMPLE_SEARCH_ANSWER },
    refusals: ['service_unavailable'],
  },
  {
    id: 'signFileDownload',
    method: 'post',
    keyless: true,
    path: '/files/{file_id}/sign-download',
    scope: 'files',
    summary: 'Sign a download under a name',
    description:
      "A signed address that saves a file's current version under `name`, or under the file's own name without it, for a key given it as a downloader. It works for 15 minutes and needs no key. A file the virus scanner found infected, or has not checked yet, does not download; one it could not check downloads with `acknowledge_unscannable`.",
    body: { schema: ApiSignDownload, example: { name: 'Q3 board pack.pdf' } },
    answer: { kind: 'json', schema: TransferUrl, example: ADDRESS },
    refusals: [
      'resource_not_found',
      'content_not_clean',
      'unscannable_not_acknowledged',
      'key_unavailable',
    ],
  },
  {
    id: 'signFilePreview',
    method: 'post',
    keyless: true,
    path: '/files/{file_id}/sign-preview',
    scope: 'files',
    summary: 'Sign a preview under a name',
    description:
      "A signed address a browser shows in a tab or a frame, for a key given the file as a downloader. It works for 15 minutes and needs no key. A PDF, a picture, a video, a sound and plain text show as themselves, an Office file as a PDF, and an iPhone photo or a TIFF as a picture, as the file's own name tells; `name` changes only what it is called. Only a file found clean has one, and one of another kind, or still being drawn, is refused `preview_unavailable`.",
    body: { schema: ApiSignPreview, example: { name: 'Q3 board pack.pdf' } },
    answer: {
      kind: 'json',
      schema: ApiSignedPreview,
      example: { ...ADDRESS, media_type: 'application/pdf' },
    },
    refusals: ['resource_not_found', 'content_not_clean', 'preview_unavailable', 'key_unavailable'],
    answerAt: { '422': 'PreviewRefused' },
  },
  {
    id: 'readFileWords',
    method: 'post',
    keyless: true,
    path: '/files/{file_id}/read-words',
    scope: 'files',
    summary: "Read a file's words",
    description:
      "The words of a file's current version, page by page, from a page and a place within it, for a key that may download it: send `next` back to read on. A file that isn't clean or has no words is answered, not refused.",
    body: { schema: ApiReadWords, example: { from_page: 1, max_characters: PAGE_TEXT_MAX } },
    answer: { kind: 'json', schema: ApiFileWords, example: EXAMPLE_WORDS },
    refusals: ['resource_not_found', 'key_unavailable'],
    answerAt: { '422': 'KeyUnavailable' },
  },
  {
    id: 'signFilePage',
    method: 'post',
    keyless: true,
    path: '/files/{file_id}/sign-page',
    scope: 'files',
    summary: 'Sign a page as a picture',
    description:
      "A signed address of one page of a file's current version as a picture, for a key that may download it. While `rendering` is true, ask again after `retry_after_seconds`. A file that isn't clean or has no pages is answered, not refused. A photo's one page is a picture of it, never the file itself.",
    body: { schema: ApiSignPage, example: { page: 1 } },
    answer: { kind: 'json', schema: ApiSignedPage, example: EXAMPLE_PAGE },
    refusals: ['resource_not_found', 'key_unavailable'],
    answerAt: { '422': 'KeyUnavailable' },
  },
] as const satisfies readonly PublicOperation[];
