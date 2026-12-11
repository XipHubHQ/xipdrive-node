/**
 * Every page of a list (`pages.ts`): a list's pages by their cursors, forward by
 * `next_cursor`, and backward by `previous_cursor` where the first page is asked before a cursor,
 * each asked with what the first was, until `has_more` says none lie beyond; and the audit trail's
 * by the query each page's `Link` names, until a page names none.
 */
import { ApiItems } from '../contracts/index.js';
import { describe, expect, it } from 'vitest';
import { jsonExample, linesExample } from '../testing/description.js';
import { jsonAnswer, stubFetch } from '../testing/fetch.js';
import { createClient } from './client.js';
import { pages } from './pages.js';

const API_KEY = 'xd_key_live_spec';
const FOLDER_ID = '01JCB6R4M5N6P7Q8R9S0T1V2W3';

/** A page of the folder's items as the description shows one, with whether more lie beyond it and its cursors. */
function itemsPage(more: Pick<ApiItems, 'has_more' | 'next_cursor' | 'previous_cursor'>): Response {
  return jsonAnswer({ ...ApiItems.parse(jsonExample('listFolderItems')), ...more });
}

/** Every page `pages` gives, in order. */
async function each<Page>(given: AsyncIterable<Page>): Promise<Page[]> {
  const read: Page[] = [];
  for await (const page of given) read.push(page);
  return read;
}

/** The query each request asked. */
function queries(requests: readonly Request[]): string[] {
  return requests.map(({ url }) => new URL(url).search);
}

describe('pages', () => {
  it('reads a list forward by each page’s next cursor, asking each with what the first was', async () => {
    const stub = stubFetch((_request, before) =>
      before === 0
        ? itemsPage({ has_more: true, next_cursor: 'c1', previous_cursor: 'c0' })
        : itemsPage({ has_more: false, next_cursor: null, previous_cursor: 'c2' }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const read = await each(pages(client.listFolderItems, { folder_id: FOLDER_ID, limit: 1 }));

    expect(read.map((page) => page.has_more)).toEqual([true, false]);
    expect(queries(stub.requests)).toEqual(['?limit=1', '?limit=1&starting_after=c1']);
    expect(new URL(stub.requests[1]?.url ?? '').pathname).toBe(`/folders/${FOLDER_ID}/items`);
  });

  it('reads a list backward by each page’s previous cursor where the first page is asked before one', async () => {
    const stub = stubFetch((_request, before) =>
      before === 0
        ? itemsPage({ has_more: true, next_cursor: 'c9', previous_cursor: 'c8' })
        : itemsPage({ has_more: false, next_cursor: 'c7', previous_cursor: 'c6' }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const read = await each(
      pages(client.listFolderItems, { folder_id: FOLDER_ID, ending_before: 'c10' }),
    );

    expect(read).toHaveLength(2);
    expect(queries(stub.requests)).toEqual(['?ending_before=c10', '?ending_before=c8']);
  });

  it('reads the audit trail by the page each page’s Link names, until one names none', async () => {
    const lines = linesExample('listAuditEvents');
    const stub = stubFetch(
      (_request, before) =>
        new Response(lines, {
          headers:
            before === 0
              ? { link: '<https://api.xipdrive.com/audit/events?after=41&limit=500>; rel="next"' }
              : {},
        }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const read = await each(pages(client.listAuditEvents, {}));

    expect(read.map(({ next }) => next)).toEqual([{ after: 41, limit: 500 }, null]);
    expect(queries(stub.requests)).toEqual(['', '?after=41&limit=500']);
  });
});
