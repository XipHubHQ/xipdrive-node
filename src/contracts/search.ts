import { z } from 'zod';
import { DOC_TYPES_MAX } from './doc-types.js';
import { FileKind } from './file-kinds.js';
import { ItemName, ListedItem } from './items.js';
import { FEATURED_KEYWORDS_MAX, KeywordValue, MaskedText, ShownKeywordValue } from './keywords.js';
import { Tag } from './metadata.js';
import { Instant, PrincipalRef, Ulid } from './primitives.js';
import { PageBox } from './renditions.js';
export const SEARCH_WORDS_MAX = 256;
export const SEARCH_FILTER_MAX = 20;
export const SEARCH_PAGE_MAX = 100;
export const HIT_PAGES_MAX = 10;
export const SNIPPET_MAX = 300;
export const HIT_MARKS_MAX = 50;
export const SEARCH_WITHIN_DAYS_MAX = 366;
export const SEARCH_COUNT_MAX = 1000;
export const SEARCH_WINDOWS: readonly number[] = [7, 30, 365];
export const FACET_VALUES_MAX = 10;
export const SEARCH_KEYWORD_FILTERS_MAX = 5;
export const HIT_KEYWORDS_MAX = 3;
export const SAVED_SEARCHES_MAX = 50;
export const SAVED_SEARCH_NAME_MAX = 120;
export const SearchSort = z.enum(['match', '-modified']);
export type SearchSort = z.infer<typeof SearchSort>;
export const KeywordFilter = z.union([
  z.strictObject({
    keyword_id: Ulid,
    values: z.array(KeywordValue).min(1).max(SEARCH_FILTER_MAX),
  }),
  z
    .strictObject({
      keyword_id: Ulid,
      from: KeywordValue.optional(),
      before: KeywordValue.optional(),
    })
    .refine((range) => range.from !== undefined || range.before !== undefined, {
      message: 'a range with an end',
    }),
]);
export type KeywordFilter = z.infer<typeof KeywordFilter>;
export const SearchQuery = z.strictObject({
  words: z.string().trim().max(SEARCH_WORDS_MAX).default(''),
  kinds: z.array(FileKind).max(FileKind.options.length).default([]),
  modified_at_gte: Instant.optional(),
  modified_at_lt: Instant.optional(),
  modified_within_days: z.number().int().min(1).max(SEARCH_WITHIN_DAYS_MAX).optional(),
  modified_by: z.array(PrincipalRef).max(SEARCH_FILTER_MAX).default([]),
  tags: z.array(Tag).max(SEARCH_FILTER_MAX).default([]),
  space_id: Ulid.optional(),
  doc_type_ids: z.array(Ulid).max(SEARCH_FILTER_MAX).default([]),
  keywords: z.array(KeywordFilter).max(SEARCH_KEYWORD_FILTERS_MAX).default([]),
  sort: SearchSort.default('match'),
  limit: z.number().int().min(1).max(SEARCH_PAGE_MAX).default(20),
  cursor: z.string().min(1).max(512).optional(),
});
export type SearchQuery = z.infer<typeof SearchQuery>;
export const SearchHit = z.object({
  item: ListedItem,
  place: ItemName.nullable(),
  pages: z.array(z.number().int().min(1)).max(HIT_PAGES_MAX),
  snippet: z.string().min(1).max(SNIPPET_MAX).nullable(),
  from_scan: z.boolean(),
  marks: z.array(PageBox).max(HIT_MARKS_MAX),
  keywords: z.array(ShownKeywordValue).max(HIT_KEYWORDS_MAX),
});
export type SearchHit = z.infer<typeof SearchHit>;
const Held = z.number().int().min(0);
export const SearchFacets = z.object({
  kinds: z.array(z.object({ kind: FileKind, count: Held })).max(FileKind.options.length),
  windows: z
    .array(z.object({ days: z.number().int().min(1).max(SEARCH_WITHIN_DAYS_MAX), count: Held }))
    .max(SEARCH_WINDOWS.length + 1),
  people: z
    .array(z.object({ principal: PrincipalRef, name: z.string().nullable(), count: Held }))
    .max(FACET_VALUES_MAX + 1 + SEARCH_FILTER_MAX),
  tags: z.array(z.object({ tag: Tag, count: Held })).max(FACET_VALUES_MAX + SEARCH_FILTER_MAX),
  types: z
    .array(z.object({ doc_type_id: Ulid, count: Held }))
    .max(DOC_TYPES_MAX + SEARCH_FILTER_MAX),
  keywords: z
    .array(
      z.object({
        keyword_id: Ulid,
        values: z
          .array(
            z.union([
              z.object({ value: KeywordValue, count: Held }),
              z.object({ masked: MaskedText, count: Held }),
            ]),
          )
          .max(FACET_VALUES_MAX + SEARCH_FILTER_MAX * SEARCH_KEYWORD_FILTERS_MAX),
      }),
    )
    .max(FEATURED_KEYWORDS_MAX),
});
export type SearchFacets = z.infer<typeof SearchFacets>;
export const SearchPage = z.object({
  hits: z.array(SearchHit),
  next_cursor: z.string().nullable(),
  total: z.number().int().min(0).max(SEARCH_COUNT_MAX),
  is_total_capped: z.boolean(),
  facets: SearchFacets.nullable(),
});
export type SearchPage = z.infer<typeof SearchPage>;
export const SavedQuery = SearchQuery.omit({ limit: true, cursor: true });
export type SavedQuery = z.infer<typeof SavedQuery>;
export const SaveSearch = z.strictObject({
  name: z.string().trim().min(1).max(SAVED_SEARCH_NAME_MAX),
  query: SavedQuery,
});
export type SaveSearch = z.infer<typeof SaveSearch>;
export const SavedSearch = z.object({
  id: Ulid,
  name: z.string().min(1).max(SAVED_SEARCH_NAME_MAX),
  query: SavedQuery,
  created_at: Instant,
});
export type SavedSearch = z.infer<typeof SavedSearch>;
export const SavedSearches = z.object({
  saved: z.array(SavedSearch).max(SAVED_SEARCHES_MAX),
});
export type SavedSearches = z.infer<typeof SavedSearches>;
