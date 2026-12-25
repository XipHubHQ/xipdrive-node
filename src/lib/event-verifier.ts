/**
 * What a host runs when XipDrive calls it with an event: the
 * signature checked per Standard Webhooks first, over the raw body as received, and only then the
 * body parsed: an event of a type this release knows, a change or an endpoint's test, read as its
 * type reads; one of a type it doesn't, by its envelope alone, for the host to ignore. A value or a
 * limit XipDrive gained after this release is read as sent. A refusal says why for the host's log;
 * its answer to XipDrive should say only that it refused. Any Standard Webhooks library verifies
 * the same event.
 */
import {
  EventEnvelope,
  EventType,
  WebhookEvent,
  safeReadAnswer,
  verifyEvent,
  type EventHeaders,
} from '../contracts/index.js';

export {
  ChangeEvent,
  EVENT_TOLERANCE_SECONDS,
  EventEnvelope,
  WEBHOOK_HEADERS,
  WebhookEvent,
  WebhookTestEvent,
} from '../contracts/index.js';
export type { EventHeaders } from '../contracts/index.js';

/**
 * An event received, verified: `envelope`, its id, type, version, instant and data whatever its
 * type, the id to deduplicate on; and `event`, as its type reads, or null for a type this release
 * doesn't know. Or why it was refused.
 */
export type ReceivedEvent =
  | {
      readonly ok: true;
      readonly envelope: EventEnvelope;
      readonly event: WebhookEvent | null;
    }
  | { readonly ok: false; readonly reason: 'missing' | 'timestamp' | 'signature' | 'body' };

export async function receiveEvent(input: {
  /** `whsec_` secrets: the current one, and the previous one while a rotation lasts. */
  readonly secrets: readonly string[];
  readonly headers: EventHeaders;
  /** The body exactly as received, before any parsing. */
  readonly body: string;
  /** Unix seconds; the clock when absent. */
  readonly now?: number;
}): Promise<ReceivedEvent> {
  const verdict = await verifyEvent(input);
  if (!verdict.ok) return verdict;
  let json: unknown;
  try {
    json = JSON.parse(input.body);
  } catch {
    return { ok: false, reason: 'body' };
  }
  const envelope = safeReadAnswer(EventEnvelope, json);
  if (!envelope.success) return { ok: false, reason: 'body' };
  if (!EventType.safeParse(envelope.data.type).success)
    return { ok: true, envelope: envelope.data, event: null };
  const event = safeReadAnswer(WebhookEvent, json);
  return event.success
    ? { ok: true, envelope: envelope.data, event: event.data }
    : { ok: false, reason: 'body' };
}
