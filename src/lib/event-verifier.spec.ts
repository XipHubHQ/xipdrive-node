/**
 * An event received (`event-verifier.ts`): one XipDrive signed is read as
 * its type reads, a change or an endpoint's test, under the current secret or the one a rotation
 * replaced; one of a type this release doesn't know is read by its envelope alone, its event null,
 * for the host to ignore; and one with no signature, signed with another secret, past the
 * tolerance, or whose body is no event, or no event of its type, is refused with why. A value or a
 * limit XipDrive gained after this release is read as sent.
 */
import {
  CURRENT_API_VERSION,
  signedEventHeaders,
  type ChangeEvent,
  type WebhookTestEvent,
} from '../contracts/index.js';
import { describe, expect, it } from 'vitest';
import { EVENT_TOLERANCE_SECONDS, receiveEvent } from './event-verifier.js';

/** A secret of the endpoint's, the one a rotation gave it, and one of another endpoint's. */
const SECRET = `whsec_${Buffer.alloc(32, 7).toString('base64')}`;
const ROTATED = `whsec_${Buffer.alloc(32, 9).toString('base64')}`;
const ELSEWHERE = `whsec_${Buffer.alloc(32, 1).toString('base64')}`;

/** When the event is sent and received, in Unix seconds. */
const NOW = 1_795_000_000;

const ID = '01JCB7D5F6G7H8J9K0M1N2P3Q4';
const SPACE_ID = '01JCB6Q2T7V8W9X0Y1Z2A3B4C5';
const ENDPOINT_ID = '01JCB7E8R9S0T1V2W3X4Y5Z6A7';

const CHANGE: ChangeEvent = {
  id: ID,
  type: 'space.changed',
  api_version: CURRENT_API_VERSION,
  created_at: '2026-11-02T14:05:09.123Z',
  data: {
    space_id: SPACE_ID,
    seq: 42,
    change_id: '01JCB7F2G3H4J5K6M7N8P9Q0R1',
    op: 'rename',
    item_ids: ['01JCB6S8E9F0G1H2J3K4M5N6P7'],
    version_ids: [],
    departed_ids: [],
  },
};

const TEST: WebhookTestEvent = {
  id: ID,
  type: 'webhook.test',
  api_version: CURRENT_API_VERSION,
  created_at: '2026-11-02T14:06:00.000Z',
  data: { webhook_endpoint_id: ENDPOINT_ID },
};

/** The headers XipDrive sends `body` with, signed under each of `secrets`. */
const headersOf = (
  body: string,
  secrets: readonly [string, ...string[]] = [SECRET],
): Promise<Record<string, string>> => signedEventHeaders({ secrets, body, eventId: ID, now: NOW });

describe('receiveEvent', () => {
  it("reads a change and an endpoint's test as their types read, under the current secret or the one a rotation replaced", async () => {
    for (const event of [CHANGE, TEST]) {
      const body = JSON.stringify(event);
      const headers = await headersOf(body, [ROTATED, SECRET]);

      for (const secrets of [[SECRET], [ROTATED], [ROTATED, SECRET]])
        expect(await receiveEvent({ secrets, headers, body, now: NOW })).toEqual({
          ok: true,
          envelope: event,
          event,
        });
    }
  });

  it("reads an event of a type this release doesn't know by its envelope alone, its event null", async () => {
    const later = { ...CHANGE, type: 'file.renamed', data: { item_id: ID } };
    const body = JSON.stringify(later);

    const received = await receiveEvent({
      secrets: [SECRET],
      headers: await headersOf(body),
      body,
      now: NOW,
    });

    expect(received).toEqual({ ok: true, envelope: later, event: null });
  });

  it('refuses an event with no signature, one signed with another secret and one past the tolerance, each with why', async () => {
    const body = JSON.stringify(CHANGE);
    const headers = await headersOf(body);

    expect(await receiveEvent({ secrets: [SECRET], headers: {}, body, now: NOW })).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(await receiveEvent({ secrets: [ELSEWHERE], headers, body, now: NOW })).toEqual({
      ok: false,
      reason: 'signature',
    });
    expect(
      await receiveEvent({
        secrets: [SECRET],
        headers,
        body,
        now: NOW + EVENT_TOLERANCE_SECONDS + 1,
      }),
    ).toEqual({ ok: false, reason: 'timestamp' });
  });

  it('reads an event holding a value and a limit this release doesn’t know, as sent', async () => {
    const later = { ...CHANGE, id: 'a-longer-id', data: { ...CHANGE.data, op: 'later_op' } };
    const body = JSON.stringify(later);

    const received = await receiveEvent({
      secrets: [SECRET],
      headers: await headersOf(body),
      body,
      now: NOW,
    });

    expect(received).toEqual({ ok: true, envelope: later, event: later });
  });

  it('refuses a signed body that is no JSON, no event, or no event of the type it names: body', async () => {
    const bodies = [
      'not json',
      JSON.stringify({ hello: 'world' }),
      JSON.stringify({ ...CHANGE, id: 7 }),
      JSON.stringify({ ...CHANGE, data: TEST.data }),
      JSON.stringify({ ...TEST, data: CHANGE.data }),
    ];

    for (const body of bodies)
      expect(
        await receiveEvent({ secrets: [SECRET], headers: await headersOf(body), body, now: NOW }),
        body,
      ).toEqual({ ok: false, reason: 'body' });
  });
});
