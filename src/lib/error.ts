/**
 * A refusal of the public API as the client raises it: its
 * status; its code, one of the contract's catalog, so a check of it is checked against the catalog,
 * or `unknown` for a code this release doesn't know and for an answer that carries no error, which
 * a client tolerates; the request's id, which support asks for; the path of each problem
 * with the request; the seconds its `Retry-After` asked; and the error as the API sent it, its code
 * as sent and any member of its code's own, such as `version_invalid`'s `valid_versions`, among
 * them. The API tells no sentence, so the exception's text is the status and the code alone,
 * `402 pinning_card_needed`, and `403 unknown` where the answer carried no error. An answer the
 * client can't read is one too: its status, the code `unknown`, and the text `The answer could not
 * be read.`, with nothing else of the answer.
 */
import {
  PUBLIC_ERROR_CODES,
  PublicApiError,
  safeReadAnswer,
  type PublicErrorCode,
} from '../contracts/index.js';

/** A refusal's code: one of the catalog's, or `unknown`. */
export type XipDriveErrorCode = PublicErrorCode | 'unknown';

/** What a refusal is made of. */
export interface XipDriveErrorInit {
  readonly status: number;
  /** The error as the API sent it; none where the answer carried none. */
  readonly error: PublicApiError['error'] | null;
  /** The request's id, as the error or the answer's `X-Request-Id` gives it; none where neither does. */
  readonly requestId: string | null;
  /** The seconds the answer's `Retry-After` asked to wait; none where it asked none. */
  readonly retryAfter: number | null;
}

/** The catalog's codes, to know one by. */
const CATALOG: ReadonlySet<string> = new Set(PUBLIC_ERROR_CODES);

function isCatalogued(code: string): code is PublicErrorCode {
  return CATALOG.has(code);
}

export class XipDriveError extends Error {
  override readonly name = 'XipDriveError';
  readonly status: number;
  readonly code: XipDriveErrorCode;
  readonly requestId: string | null;
  readonly details: readonly { readonly path: string }[];
  readonly retryAfter: number | null;
  readonly error: PublicApiError['error'] | null;

  constructor(init: XipDriveErrorInit) {
    super(`${init.status} ${init.error?.code ?? 'unknown'}`);
    this.status = init.status;
    this.code = init.error !== null && isCatalogued(init.error.code) ? init.error.code : 'unknown';
    this.requestId = init.requestId;
    this.details = init.error?.details ?? [];
    this.retryAfter = init.retryAfter;
    this.error = init.error;
  }
}

/** What a call raises for an answer it can't read: its status, and nothing else of the answer. */
export function unreadableError(status: number): XipDriveError {
  const unread = new XipDriveError({ status, error: null, requestId: null, retryAfter: null });
  unread.message = 'The answer could not be read.';
  return unread;
}

/** The whole seconds an answer's `Retry-After` asks; none where it asks none in seconds. */
export function retryAfterOf(headers: Headers): number | null {
  const value = headers.get('retry-after')?.trim() ?? '';
  return /^\d+$/.test(value) ? Number(value) : null;
}

/** The refusal an answer tells: its error, where its body holds one, and its headers'. */
export async function errorOf(response: Response): Promise<XipDriveError> {
  const body: unknown = await response.json().catch(() => null);
  const told = safeReadAnswer(PublicApiError, body);
  const error = told.success ? told.data.error : null;
  return new XipDriveError({
    status: response.status,
    error,
    requestId: error?.request_id ?? response.headers.get('x-request-id'),
    retryAfter: retryAfterOf(response.headers),
  });
}
