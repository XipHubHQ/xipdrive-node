/**
 * The client (`client.ts`), held to the published description, the committed
 * `openapi.json`, which is held to the API's contract: a method for each operation it
 * describes and no other; each sent as it describes, to its path with its ids, with the key and the
 * version, a `POST` with an `Idempotency-Key`; and the answer each example shows read as shown, a
 * page of the trail with the page after it, a download as its address. And its asking again: after
 * the wait a `Retry-After` asks or a backoff, a `POST` under the same key, until its tries are
 * spent or its call is cancelled; a refusal asking again would not change, or a wait longer than a
 * client waits, raised at once; each refusal a `XipDriveError` with its code, `unknown` for one the
 * catalog lacks, for an answer with no error and for an error without `doc_url`. And an answer it
 * can't read: an error with its status and the words that say so, holding nothing of the answer.
 * A value, a limit or a kind the API gained after this release is no such answer: it is read as sent.
 */
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DESCRIBED,
  jsonExample,
  linesExample,
  type DescribedOperation,
} from '../testing/description.js';
import { jsonAnswer, refusalAnswer, REQUEST_ID, stubFetch } from '../testing/fetch.js';
import { API_VERSION, createClient, type Client } from './client.js';
import { XipDriveError } from './error.js';

const API_KEY = 'xd_key_live_spec';
const ID = '01JCB6S8E9F0G1H2J3K4M5N6P7';

/** A method of the client by the name the description gives it, called as its reader calls it. */
function methodOf(client: Client, id: string): (params: object) => Promise<unknown> {
  const methods: Readonly<Record<string, unknown>> = client;
  const method = methods[id];
  if (typeof method !== 'function') throw new Error(`the client has no method ${id}`);
  return async (params) => method(params);
}

/** What a reader of the description gives an operation: an id for each id its path names. */
function paramsOf(operation: DescribedOperation): Record<string, string> {
  return Object.fromEntries(operation.ids.map((name) => [name, ID]));
}

/** The answer the API gives, as the operation's example shows it. */
function shownAnswerOf(operation: DescribedOperation): Response {
  const { answer } = operation;
  if (answer.kind === 'redirect')
    return new Response(null, { status: 302, headers: { location: answer.example } });
  if (answer.kind === 'lines')
    return new Response(answer.example, { headers: { 'content-type': 'application/x-ndjson' } });
  return jsonAnswer(answer.example);
}

/** Each line of JSON lines, parsed. */
function linesOf(text: string): unknown[] {
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line): unknown => JSON.parse(line));
}

/** What the client reads an example as: its JSON, its lines with no page after them, or its address. */
function readOf(operation: DescribedOperation): unknown {
  const { answer } = operation;
  return answer.kind === 'lines' ? { lines: linesOf(answer.example), next: null } : answer.example;
}

/** The refusal a call raises, or a failure where it raises none. */
async function refusalOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => new Error('the call was answered'),
    (refusal: unknown) => refusal,
  );
}

describe('the client, held to the published description', () => {
  it('has a method for each operation the description describes, and no other', () => {
    const client = createClient({ apiKey: API_KEY });

    expect(Object.keys(client).sort()).toEqual(DESCRIBED.map(({ id }) => id).sort());
  });

  it('sends each operation as the description describes it, and reads the answer its example shows as shown', async () => {
    for (const operation of DESCRIBED) {
      const stub = stubFetch(() => shownAnswerOf(operation));
      const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

      const read = await methodOf(client, operation.id)(paramsOf(operation));

      expect(stub.requests, operation.id).toHaveLength(1);
      const [request] = stub.requests;
      expect(request?.method, operation.id).toBe(operation.method.toUpperCase());
      expect(request?.url, operation.id).toBe(
        `https://api.xipdrive.com${operation.path.replace(/\{\w+\}/g, ID)}`,
      );
      expect(request?.headers.get('authorization'), operation.id).toBe(`Bearer ${API_KEY}`);
      expect(request?.headers.get('xip-version'), operation.id).toBe(API_VERSION);
      expect(request?.headers.has('idempotency-key'), operation.id).toBe(
        operation.hasIdempotencyKey,
      );
      expect(read, operation.id).toEqual(readOf(operation));
    }
  });
});

describe('the client’s requests and answers', () => {
  it('sends a query’s members as its parameters, and a body’s as its JSON, at the address it is made with', async () => {
    const stub = stubFetch((request) =>
      jsonAnswer(jsonExample(request.method === 'GET' ? 'listFolderItems' : 'redeliverEvent')),
    );
    const client = createClient({
      apiKey: API_KEY,
      baseUrl: 'https://api.example.test/',
      fetch: stub.fetch,
    });

    await client.listFolderItems({ folder_id: ID, limit: 50, starting_after: 'cursor' });
    await client.redeliverEvent({ event_id: ID, webhook_endpoint_id: ID });

    const [list, redeliver] = stub.requests;
    expect(list?.url).toBe(
      `https://api.example.test/folders/${ID}/items?limit=50&starting_after=cursor`,
    );
    expect(redeliver?.url).toBe(`https://api.example.test/events/${ID}/redeliver`);
    expect(redeliver?.headers.get('content-type')).toBe('application/json');
    expect(await redeliver?.json()).toEqual({ webhook_endpoint_id: ID });
  });

  it('sends a POST’s own Idempotency-Key as RFC 9651 writes a string, quoted and escaped', async () => {
    const stub = stubFetch(() => jsonAnswer(jsonExample('redeliverEvent')));
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    await client.redeliverEvent({ event_id: ID }, { idempotencyKey: 'run "7" \\ retry' });

    expect(stub.requests[0]?.headers.get('idempotency-key')).toBe('"run \\"7\\" \\\\ retry"');
  });

  it('reads a page of the audit trail’s lines, and the query of the page after it from its Link', async () => {
    const lines = linesExample('listAuditEvents');
    const stub = stubFetch(
      (_request, before) =>
        new Response(lines, {
          headers:
            before === 0
              ? { link: '<https://api.xipdrive.com/audit/events?after=41&limit=1>; rel="next"' }
              : {},
        }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const first = await client.listAuditEvents({ after: 40, limit: 1 });
    const last = await client.listAuditEvents(first.next ?? {});

    expect(first.lines).toEqual(linesOf(lines));
    expect(first.next).toEqual({ after: 41, limit: 1 });
    expect(last.next).toBeNull();
    expect(stub.requests.map(({ url }) => new URL(url).search)).toEqual([
      '?after=40&limit=1',
      '?after=41&limit=1',
    ]);
  });

  it('reads a download as the address it is sent to, never following it', async () => {
    const address = 'https://content.example/file?signature=a%2Fb';
    const stub = stubFetch(
      () => new Response(null, { status: 302, headers: { location: address } }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const read = await client.getFileContent({ file_id: ID, acknowledge_unscannable: 'true' });

    expect(read).toBe(address);
    expect(stub.requests[0]?.redirect).toBe('manual');
    expect(new URL(stub.requests[0]?.url ?? '').search).toBe('?acknowledge_unscannable=true');
  });
});

describe('the client’s refusals', () => {
  it('raises at once a refusal asking again would not change, with its code, its request’s id and its problems', async () => {
    const stub = stubFetch(() => refusalAnswer(404, 'resource_not_found'));
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const refusal = await refusalOf(client.getItem({ item_id: ID }));

    expect(refusal).toBeInstanceOf(XipDriveError);
    expect(refusal).toMatchObject({
      status: 404,
      code: 'resource_not_found',
      requestId: REQUEST_ID,
      details: [],
      retryAfter: null,
      message: '404 resource_not_found',
    });
    expect(stub.requests).toHaveLength(1);
  });

  it('reads each problem of a refusal as the path it names, and makes its text of the status and the code', async () => {
    const stub = stubFetch(() =>
      refusalAnswer(400, 'parameter_invalid', {}, ['query.limit', 'query.starting_after']),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const refusal = await refusalOf(client.listFolderItems({ folder_id: ID }));

    expect(refusal).toMatchObject({
      details: [{ path: 'query.limit' }, { path: 'query.starting_after' }],
      message: '400 parameter_invalid',
    });
  });

  it('reads a code the catalog lacks as unknown, the error kept as sent, and an answer with no error as unknown', async () => {
    const stub = stubFetch((_request, before) =>
      before === 0
        ? refusalAnswer(409, 'resource_conflict')
        : new Response('<html>Forbidden</html>', {
            status: 403,
            headers: { 'x-request-id': REQUEST_ID },
          }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const unknown = await refusalOf(client.getSpace({ space_id: ID }));
    const untold = await refusalOf(client.getSpace({ space_id: ID }));

    expect(unknown).toMatchObject({ status: 409, code: 'unknown' });
    expect(unknown).toHaveProperty('error.code', 'resource_conflict');
    expect(untold).toMatchObject({
      status: 403,
      code: 'unknown',
      error: null,
      requestId: REQUEST_ID,
      message: '403 unknown',
    });
  });

  it('reads an error without doc_url as unknown, the error null and its status kept', async () => {
    // An error the API's own filter doesn't answer carries no doc_url, as the body parser's own
    // refusal doesn't. This one lacks doc_url alone, so its code, which the catalog holds, reads as
    // unknown only because the reader holds an error to the contract.
    const error = {
      code: 'parameter_invalid',
      details: [],
      request_id: REQUEST_ID,
    };
    const stub = stubFetch(
      () =>
        new Response(JSON.stringify({ error }), {
          status: 400,
          headers: { 'content-type': 'application/json', 'x-request-id': REQUEST_ID },
        }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const refusal = await refusalOf(client.getItem({ item_id: ID }));

    expect(refusal).toBeInstanceOf(XipDriveError);
    expect(refusal).toMatchObject({
      status: 400,
      code: 'unknown',
      error: null,
      requestId: REQUEST_ID,
      message: '400 unknown',
    });
    expect(stub.requests).toHaveLength(1);
  });
});

describe('the client’s unreadable answers', () => {
  /** What each unreadable answer carries, which no error may hold. */
  const HELD = 'signature=example';

  /** The error a call raises for an answer it can't read, held to hold nothing of that answer. */
  async function expectUnread(call: Promise<unknown>, status: number): Promise<void> {
    const unread = await refusalOf(call);

    expect(unread).toBeInstanceOf(XipDriveError);
    expect(unread).toMatchObject({
      status,
      code: 'unknown',
      error: null,
      requestId: null,
      details: [],
      retryAfter: null,
      message: 'The answer could not be read.',
    });
    expect(unread).not.toHaveProperty('cause');
    // Its text, its stack and every member, as a log writes them.
    expect(inspect(unread, { depth: null, showHidden: true })).not.toContain(HELD);
  }

  /** A client whose every request is answered with `response`. */
  function answeredBy(response: () => Response): Client {
    return createClient({ apiKey: API_KEY, fetch: stubFetch(response).fetch });
  }

  it('says so of a 2xx that isn’t JSON, keeping its status and nothing of it', async () => {
    const client = answeredBy(
      () =>
        new Response(`<html>${HELD}</html>`, {
          headers: { 'content-type': 'text/html', 'x-request-id': HELD },
        }),
    );

    await expectUnread(client.getItem({ item_id: ID }), 200);
  });

  it('says so of text after an answer’s JSON', async () => {
    const body = `${JSON.stringify(jsonExample('getItem'))} ${HELD}`;
    const client = answeredBy(() => new Response(body));

    await expectUnread(client.getItem({ item_id: ID }), 200);
  });

  it('says so of an answer of a shape its operation doesn’t give', async () => {
    const client = answeredBy(() => jsonAnswer({ id: HELD }));

    await expectUnread(client.getItem({ item_id: ID }), 200);
  });

  it('says so of a line of the audit trail that isn’t JSON', async () => {
    const [line] = linesExample('listAuditEvents').split('\n');
    const client = answeredBy(() => new Response(`${line ?? ''}\n${HELD}\n`));

    await expectUnread(client.listAuditEvents(), 200);
  });

  it('says so of a download that is no redirect to an address it can read', async () => {
    const answers = [
      new Response(`<html>${HELD}</html>`),
      new Response(null, { status: 302, headers: { 'x-request-id': HELD } }),
      new Response(null, {
        status: 302,
        headers: { location: `https://content.example:${HELD}/file` },
      }),
    ];
    for (const answer of answers) {
      const client = answeredBy(() => answer);

      await expectUnread(client.getFileContent({ file_id: ID }), answer.status);
    }
  });
});

describe('the client’s reading of an answer holding more than it knows', () => {
  /** A client whose every request is answered with `response`. */
  function answeredBy(response: () => Response): Client {
    return createClient({ apiKey: API_KEY, fetch: stubFetch(response).fetch });
  }

  it('answers a value its list doesn’t name, as sent', async () => {
    const shown = jsonExample('getItem') as Readonly<Record<string, unknown>>;
    const item = { ...shown, type: 'shortcut', scan: 'held' };
    const client = answeredBy(() => jsonAnswer(item));

    await expect(client.getItem({ item_id: ID })).resolves.toEqual(item);
  });

  it('answers a page holding an event of a type it doesn’t know, as sent', async () => {
    const shown = jsonExample('listEvents') as { readonly data: readonly object[] };
    const later = { id: ID, type: 'item.later', data: { item_id: ID } };
    const page = { ...shown, data: [...shown.data, later] };
    const client = answeredBy(() => jsonAnswer(page));

    await expect(client.listEvents()).resolves.toEqual(page);
  });

  it('answers a line of the trail with a new value and one past a limit, as sent', async () => {
    const [first = ''] = linesExample('listAuditEvents').split('\n');
    const shown = JSON.parse(first) as Readonly<Record<string, unknown>>;
    const line = { ...shown, outcome: 'held', client_agent: 'a'.repeat(600) };
    const client = answeredBy(() => new Response(`${JSON.stringify(line)}\n`));

    await expect(client.listAuditEvents()).resolves.toEqual({ lines: [line], next: null });
  });

  it('keeps a refusal’s code where it lists an API version the client doesn’t know', async () => {
    const error = {
      code: 'version_invalid',
      details: [],
      request_id: REQUEST_ID,
      doc_url: 'https://developer.example.com/errors',
      valid_versions: ['2099-01-01'],
    };
    const client = answeredBy(() => new Response(JSON.stringify({ error }), { status: 400 }));

    const refusal = await refusalOf(client.getItem({ item_id: ID }));

    expect(refusal).toMatchObject({ status: 400, code: 'version_invalid', error });
  });
});

describe('the client’s asking again', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks a refused POST again after the wait its Retry-After asks, under the same Idempotency-Key', async () => {
    const event = jsonExample('redeliverEvent');
    const stub = stubFetch((_request, before) =>
      before === 0
        ? refusalAnswer(429, 'rate_limit_exceeded', { 'retry-after': '2' })
        : jsonAnswer(event),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const read = client.redeliverEvent({ event_id: ID, webhook_endpoint_id: ID });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(stub.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(read).resolves.toEqual(event);
    expect(stub.requests).toHaveLength(2);
    const [first, second] = stub.requests.map((request) => request.headers.get('idempotency-key'));
    expect(first).toMatch(/^"[0-9a-f-]{36}"$/);
    expect(second).toBe(first);
  });

  it('asks again after a network failure and a 5xx, by a backoff, and raises the last refusal once its tries are spent', async () => {
    const stub = stubFetch((_request, before) => {
      if (before === 0) throw new TypeError('fetch failed');
      return before === 1
        ? refusalAnswer(503, 'service_unavailable')
        : refusalAnswer(500, 'internal_error');
    });
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const refusal = refusalOf(client.getItem({ item_id: ID }));
    await vi.advanceTimersByTimeAsync(499);
    expect(stub.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await refusal).toMatchObject({ status: 500, code: 'internal_error' });
    expect(stub.requests).toHaveLength(3);
  });

  it('asks as many times again as it is made to', async () => {
    const stub = stubFetch(() => refusalAnswer(503, 'service_unavailable'));
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch, retries: 0 });

    const refusal = await refusalOf(client.getItem({ item_id: ID }));

    expect(refusal).toMatchObject({ status: 503, code: 'service_unavailable' });
    expect(stub.requests).toHaveLength(1);
  });

  it('raises at once a refusal whose Retry-After asks longer than a client waits, with the wait it asks', async () => {
    const stub = stubFetch(() =>
      refusalAnswer(429, 'rate_limit_exceeded', { 'retry-after': '3600' }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });

    const refusal = await refusalOf(client.getItem({ item_id: ID }));

    expect(refusal).toMatchObject({ status: 429, code: 'rate_limit_exceeded', retryAfter: 3600 });
    expect(stub.requests).toHaveLength(1);
  });

  it('stops waiting to ask again once its call is cancelled, with the cancel’s reason', async () => {
    const stub = stubFetch(() =>
      refusalAnswer(503, 'service_unavailable', { 'retry-after': '30' }),
    );
    const client = createClient({ apiKey: API_KEY, fetch: stub.fetch });
    const cancel = new AbortController();
    const reason = new Error('the reader left');

    const refusal = refusalOf(client.getItem({ item_id: ID }, { signal: cancel.signal }));
    await vi.advanceTimersByTimeAsync(1_000);
    cancel.abort(reason);

    expect(await refusal).toBe(reason);
    expect(stub.requests).toHaveLength(1);
  });
});
