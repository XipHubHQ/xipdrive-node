/**
 * A typed client of XipDrive's public API, made from the contract
 * the API's OpenAPI document is made from, `PUBLIC_OPERATIONS`, so the client and the published
 * description share one source. Each operation is a method named by its `operationId`: it takes
 * the ids its path names and the members its query or its body takes, by the names the API gives
 * them, and reads the answer with the operation's own schema: JSON as its schema reads it;
 * the audit trail's JSON lines, with the query of the page after them; or the address a download
 * is sent to.
 *
 * Every request names the version the client was made for, `API_VERSION`, and a `POST` that changes
 * something carries one `Idempotency-Key` on each of its tries. A request that may pass when asked again, after a
 * network failure, a `408`, a `429` or a `5xx`, is asked again after the wait its `Retry-After`
 * asks, or a backoff, twice unless the client is made to ask more or fewer times; any other
 * refusal, and the last, is a `XipDriveError` with its code. An answer the client can't read is one
 * too, which holds its status and nothing else of the answer.
 */
import {
  API_VERSION_HEADER,
  CURRENT_API_VERSION,
  PUBLIC_API_URL,
  PUBLIC_OPERATIONS,
  readAnswer,
  type PublicOperation,
} from '../contracts/index.js';
import type { z } from 'zod';
import { errorOf, retryAfterOf, unreadableError } from './error.js';

/** The version of the public API the client was made for, which every request names. */
export const API_VERSION = CURRENT_API_VERSION;

/** How many times a request that may pass is asked again, unless the client says otherwise. */
const RETRIES = 2;

/** The wait before a request is first asked again; it doubles at each try. */
const BACKOFF_MS = 500;

/** The most a backoff grows by at random, so clients refused together don't ask again together. */
const JITTER = 0.25;

/** The longest `Retry-After` a client waits for: a longer one is its caller's to wait for. */
const MOST_WAIT_SECONDS = 60;

/** The page after a page of lines, as its `Link` names it (RFC 8288). */
const NEXT_LINK = /<([^>]*)>\s*;\s*rel="?next"?/;

/** Every operation of the public API, as its contract writes it. */
type Operation = (typeof PUBLIC_OPERATIONS)[number];

/** An operation's `operationId`: its method's name. */
export type OperationId = Operation['id'];

type OperationOf<Id extends OperationId> = Extract<Operation, { readonly id: Id }>;

/** The names a path's braces hold: `space_id` for `/spaces/{space_id}/items`. */
type PathNames<Path extends string> = Path extends `${string}{${infer Name}}${infer Rest}`
  ? Name | PathNames<Rest>
  : never;

/** What a caller gives for a schema: each member its input takes, as its output reads it. */
type Given<Schema extends z.ZodType> = {
  [Name in keyof z.input<Schema>]: z.output<Schema>[Name & keyof z.output<Schema>];
};

/** An intersection's members on one object, as an editor shows them. */
type Flat<Members> = { [Name in keyof Members]: Members[Name] };

type QueryOf<Op extends Operation> = Op extends { readonly query: infer Query extends z.ZodType }
  ? Given<Query>
  : unknown;

type BodyOf<Op extends Operation> = Op extends {
  readonly body: { readonly schema: infer Body extends z.ZodType };
}
  ? Given<Body>
  : unknown;

/** What an operation's method takes: the ids its path names, and the members its query or body takes. */
export type ParamsOf<Id extends OperationId> = Flat<
  { readonly [Name in PathNames<OperationOf<Id>['path']>]: string } & QueryOf<OperationOf<Id>> &
    BodyOf<OperationOf<Id>>
>;

/** A page of JSON lines: its lines, in order, and the query of the page after it, none after the last. */
export interface LinesPage<Line, Next> {
  readonly lines: readonly Line[];
  readonly next: Next | null;
}

type NextOf<Op extends Operation> = Op extends { readonly query: infer Query extends z.ZodType }
  ? z.output<Query>
  : never;

/** What an operation's method answers: its JSON as its schema reads it, a page of its lines, or the address it sends a download to. */
export type AnswerOf<Id extends OperationId> = OperationOf<Id>['answer'] extends {
  readonly kind: 'json';
  readonly schema: infer Schema extends z.ZodType;
}
  ? z.output<Schema>
  : OperationOf<Id>['answer'] extends {
        readonly kind: 'lines';
        readonly schema: infer Schema extends z.ZodType;
      }
    ? LinesPage<z.output<Schema>, NextOf<OperationOf<Id>>>
    : string;

/** What a read may also be given: a signal that cancels it, its waits to ask again among it. */
export interface ReadOptions {
  readonly signal?: AbortSignal;
}

/** What a `POST` may also be given: the `Idempotency-Key` its operation goes by, a new one unless given. */
export interface PostOptions extends ReadOptions {
  readonly idempotencyKey?: string;
}

type OptionsOf<Id extends OperationId> =
  OperationOf<Id> extends { readonly keyless: true }
    ? ReadOptions
    : OperationOf<Id>['method'] extends 'post'
      ? PostOptions
      : ReadOptions;

/** The method of the operation `Id` names: its parameters, optional where each of them is. */
export type Method<Id extends OperationId> = (
  ...args: Partial<ParamsOf<Id>> extends ParamsOf<Id>
    ? [params?: ParamsOf<Id>, options?: OptionsOf<Id>]
    : [params: ParamsOf<Id>, options?: OptionsOf<Id>]
) => Promise<AnswerOf<Id>>;

/** XipDrive's public API: a method for each operation, named by its `operationId`. */
export type Client = { readonly [Id in OperationId]: Method<Id> };

export interface ClientOptions {
  /** The team's API key, as a team admin made it: `xd_key_live_…`. */
  readonly apiKey: string;
  /** Where the public API answers: `https://api.xipdrive.com` unless given. */
  readonly baseUrl?: string;
  /** The `fetch` requests are sent by: the global one unless given. */
  readonly fetch?: typeof globalThis.fetch;
  /** How many times a request that may pass is asked again: 2 unless given. */
  readonly retries?: number;
}

/** An operation's parameters by name, as a call gives them. */
type Params = Readonly<Record<string, unknown>>;

/**
 * A client of the public API that asks with the key `options.apiKey`. A value a later release of
 * the API sends, one these types don't name, is answered as sent.
 */
export function createClient(options: ClientOptions): Client {
  const operations: readonly PublicOperation[] = PUBLIC_OPERATIONS;
  const methods = operations.map((operation) => [
    operation.id,
    (params: Params = {}, call: PostOptions = {}): Promise<unknown> =>
      send(options, operation, params, call),
  ]);
  // Each method is made from the operation its type is made from, so the methods are those the
  // type names; `client.spec.ts` holds both to the published description.
  return Object.fromEntries(methods) as Client;
}

/** An operation asked, and asked again while it may pass: its answer, or its refusal. */
async function send(
  options: ClientOptions,
  operation: PublicOperation,
  params: Params,
  call: PostOptions,
): Promise<unknown> {
  const base = (options.baseUrl ?? PUBLIC_API_URL).replace(/\/+$/, '');
  const fetching = options.fetch ?? globalThis.fetch;
  const retries = options.retries ?? RETRIES;
  const { url, init } = requestOf(options.apiKey, base, operation, params, call);
  for (let tries = 1; ; tries += 1) {
    let response: Response;
    try {
      response = await fetching(url, init);
    } catch (failure) {
      if (call.signal?.aborted === true || tries > retries) throw failure;
      await waited(backoff(tries), call.signal);
      continue;
    }
    const answered = await answerOf(base, operation, response);
    if (answered !== null) return answered.value;
    const wait = tries > retries || !isRetryable(response.status) ? null : waitOf(response, tries);
    if (wait === null) throw await errorOf(response);
    await response.body?.cancel();
    await waited(wait, call.signal);
  }
}

/** The request a call makes: the operation's path with its ids, its query or its body, and its headers. */
function requestOf(
  apiKey: string,
  base: string,
  operation: PublicOperation,
  params: Params,
  call: PostOptions,
): { readonly url: URL; readonly init: RequestInit } {
  const inPath = new Set<string>();
  const path = operation.path.replace(/\{(\w+)\}/g, (_braced, name: string) => {
    inPath.add(name);
    return encodeURIComponent(String(params[name]));
  });
  const url = new URL(`${base}${path}`);
  const members = Object.entries(params).filter(
    ([name, value]) => !inPath.has(name) && value !== undefined,
  );
  const headers = new Headers({
    authorization: `Bearer ${apiKey}`,
    [API_VERSION_HEADER]: API_VERSION,
  });
  // A download's answer is the address of its content, never the content.
  const redirect = operation.answer.kind === 'redirect' ? 'manual' : 'follow';
  if (operation.method === 'get') {
    for (const [name, value] of members) url.searchParams.set(name, String(value));
    return { url, init: { method: 'GET', headers, redirect, signal: call.signal } };
  }
  headers.set('content-type', 'application/json');
  // A read asked by a body changes nothing, and takes no key.
  if (operation.keyless !== true)
    headers.set('idempotency-key', quoted(call.idempotencyKey ?? globalThis.crypto.randomUUID()));
  const body = JSON.stringify(Object.fromEntries(members));
  return { url, init: { method: 'POST', headers, body, redirect, signal: call.signal } };
}

/** A key as RFC 9651 writes a string: quoted, its `"` and `\` escaped. */
function quoted(key: string): string {
  return `"${key.replace(/["\\]/g, '\\$&')}"`;
}

/**
 * The operation's answer in `response`, as its contract reads it: the address a download is sent
 * to, as the API gives it; or a `2xx`'s JSON, or its lines and the page after them. None where the
 * response is a refusal. A value or a limit the API gained after this release is read as sent. An
 * answer that reads as none of these raises an error that holds nothing of it.
 */
async function answerOf(
  base: string,
  operation: PublicOperation,
  response: Response,
): Promise<{ readonly value: unknown } | null> {
  const { answer } = operation;
  if (answer.kind === 'redirect') {
    if (response.status >= 400) return null;
    const address = addressOf(base, response);
    if (address === null) throw unreadableError(response.status);
    return { value: address };
  }
  if (!response.ok) return null;
  // Read before it is parsed, so that a dropped connection or a cancelled call fails as itself.
  const text = await response.text();
  try {
    if (answer.kind === 'json') return { value: readAnswer(answer.schema, JSON.parse(text)) };
    const lines = text.split('\n').filter((line) => line.trim() !== '');
    return {
      value: {
        lines: lines.map((line) => readAnswer(answer.schema, JSON.parse(line))),
        next: nextOf(base, operation, response),
      },
    };
  } catch {
    // The parser's and the schema's errors quote what they read.
    throw unreadableError(response.status);
  }
}

/** The address a download's redirect names; none where the answer is no redirect to one. */
function addressOf(base: string, response: Response): string | null {
  const location = response.headers.get('location');
  if (response.status < 300 || location === null) return null;
  if (URL.canParse(location)) return location;
  return URL.canParse(location, base) ? new URL(location, base).href : null;
}

/** The query of the page after this one, which its `Link` names with `rel="next"`; none after the last. */
function nextOf(base: string, operation: PublicOperation, response: Response): unknown {
  const next = NEXT_LINK.exec(response.headers.get('link') ?? '')?.[1];
  if (next === undefined || operation.query === undefined) return null;
  return operation.query.parse(Object.fromEntries(new URL(next, base).searchParams));
}

/** Whether a refusal may pass when asked again: a timeout, a limit reached, or the service failing. */
function isRetryable(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/**
 * The wait before asking again: what `Retry-After` asks, or a backoff where it asks nothing; none
 * where it asks longer than a client waits.
 */
function waitOf(response: Response, tries: number): number | null {
  const asked = retryAfterOf(response.headers);
  if (asked === null) return backoff(tries);
  return asked <= MOST_WAIT_SECONDS ? asked * 1000 : null;
}

/** The backoff after the try `tries`, 1 for the first: doubling, grown by up to a quarter at random. */
function backoff(tries: number): number {
  return BACKOFF_MS * 2 ** (tries - 1) * (1 + JITTER * Math.random());
}

/** A wait of `ms`, or until `signal` cancels it, its reason the refusal. */
async function waited(ms: number, signal: AbortSignal | undefined): Promise<void> {
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const cancel = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}
