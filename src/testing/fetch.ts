/**
 * A `fetch` for the SDK's specs: each request it is sent kept to read, and answered
 * by the spec's own answer, given the request and how many came before it. No request leaves the
 * process. And the answers the public API gives, as the specs shape them.
 */
import { docUrlOf } from '../contracts/index.js';

/** The request's id every refusal names. */
export const REQUEST_ID = '01JCB7A1B2C3D4E5F6G7H8J9K0';

export interface StubFetch {
  readonly fetch: typeof globalThis.fetch;
  /** Each request sent, in order. */
  readonly requests: readonly Request[];
}

/** A `fetch` that answers each request with `answer`'s response, or its failure. */
export function stubFetch(
  answer: (request: Request, before: number) => Response | Promise<Response>,
): StubFetch {
  const requests: Request[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    requests.push(request);
    return answer(request, requests.length - 1);
  };
  return { fetch, requests };
}

/** A `200` with `body` as its JSON. */
export function jsonAnswer(
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/**
 * A refusal as the public API tells it: `code`, the path of each problem it names, the request's
 * id, where the developer portal tells the code, and `headers` beside its own.
 */
export function refusalAnswer(
  status: number,
  code: string,
  headers: Readonly<Record<string, string>> = {},
  paths: readonly string[] = [],
): Response {
  const error = {
    code,
    details: paths.map((path) => ({ path })),
    request_id: REQUEST_ID,
    doc_url: docUrlOf(code),
  };
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': REQUEST_ID, ...headers },
  });
}
