/**
 * Every page of a list, one after another, each asked with
 * what the first was: a list's pages by their cursors, forward by `next_cursor`, or backward by
 * `previous_cursor` where the first page was asked before a cursor, while `has_more` says more lie
 * that way; and the audit trail's pages by the query each page names for the one after it, until a
 * page names none. Each page of the trail ends with the checkpoint that vouches for it, so a reader
 * verifies the trail page by page, keeping each page's checkpoint for the next.
 */
import type { LinesPage, ReadOptions } from './client.js';

/** A page of a list: whether more lie beyond it, and the cursors of its last and first items. */
interface ListPage {
  readonly has_more: boolean;
  readonly next_cursor: string | null;
  readonly previous_cursor: string | null;
}

/** The pages of `read`'s list, from the one `params` asks, each asked with `params` and `options`. */
export async function* pages<
  Params extends object,
  Page extends ListPage | LinesPage<unknown, Params>,
>(
  read: (params: Params, options?: ReadOptions) => Promise<Page>,
  params: Params,
  options?: ReadOptions,
): AsyncGenerator<Page, void, undefined> {
  let asked: Params | null = params;
  while (asked !== null) {
    const page: Page = await read(asked, options);
    yield page;
    asked = afterPage(page, asked);
  }
}

/** What the page after `page` is asked with, `asked` having asked it; none after the last. */
function afterPage<Params extends object>(
  page: ListPage | LinesPage<unknown, Params>,
  asked: Params,
): Params | null {
  if ('lines' in page) return page.next === null ? null : { ...asked, ...page.next };
  if (!page.has_more) return null;
  if ('ending_before' in asked && asked.ending_before !== undefined)
    return page.previous_cursor === null ? null : { ...asked, ending_before: page.previous_cursor };
  return page.next_cursor === null ? null : { ...asked, starting_after: page.next_cursor };
}
