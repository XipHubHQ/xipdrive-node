/**
 * The public API's published description as the SDK's specs read it: the committed
 * `openapi.json`, which is held to the API's contract. Each operation it
 * describes that the client has, by its `operationId`: its method, its path and the ids it names,
 * whether it asks an `Idempotency-Key`, and the answer its example shows. The standard pinning
 * API's operations are IPFS's own tools' to call, and the client has none of them.
 */
import { readFileSync } from 'node:fs';
import { PINNING_OPERATIONS } from '../contracts/index.js';
import { z } from 'zod';

/** The ids of the standard pinning API's operations, which the description holds apart. */
const PINNING_IDS: ReadonlySet<string> = new Set(PINNING_OPERATIONS.map(({ id }) => id));

/** A reference to the `Idempotency-Key` header's parameter. */
const IDEMPOTENCY_KEY = '#/components/parameters/IdempotencyKey';

/** Where a reference to one of the description's own headers points. */
const HEADERS = '#/components/headers/';

/**
 * A header as the description gives it: inline, with its example where it shows one, or as a
 * reference to one of the description's own headers.
 */
const Header = z.looseObject({ $ref: z.string().optional(), example: z.unknown().optional() });
type Header = z.infer<typeof Header>;

/** A content an answer gives, with the example it shows. */
const Shown = z.looseObject({ example: z.unknown() });

/** As much of the description as the specs read. */
const Description = z.object({
  paths: z.record(
    z.string(),
    z.record(
      z.string(),
      z.looseObject({
        operationId: z.string(),
        parameters: z.array(
          z.looseObject({
            name: z.string().optional(),
            in: z.string().optional(),
            $ref: z.string().optional(),
          }),
        ),
        responses: z.record(
          z.string(),
          z.looseObject({
            headers: z.record(z.string(), Header).optional(),
            content: z.record(z.string(), Shown).optional(),
          }),
        ),
      }),
    ),
  ),
  components: z.looseObject({ headers: z.record(z.string(), Header) }),
});
type Responses = z.infer<typeof Description>['paths'][string][string]['responses'];
type OwnHeaders = z.infer<typeof Description>['components']['headers'];

/**
 * The answer an operation's example shows: JSON, JSON lines, or the address it redirects to, as a
 * `Location` header carries it, percent-encoded where the example writes a character no header can.
 */
export type ShownAnswer =
  | { readonly kind: 'json'; readonly example: unknown }
  | { readonly kind: 'lines'; readonly example: string }
  | { readonly kind: 'redirect'; readonly example: string };

export interface DescribedOperation {
  readonly id: string;
  readonly method: string;
  readonly path: string;
  /** The names of the ids its path holds. */
  readonly ids: readonly string[];
  readonly hasIdempotencyKey: boolean;
  readonly answer: ShownAnswer;
}

/** The example a header shows: its own, or that of the header of `headers` it refers to. */
function exampleOf(header: Header | undefined, headers: OwnHeaders): unknown {
  if (header?.$ref === undefined) return header?.example;
  const referred = header.$ref.startsWith(HEADERS)
    ? headers[header.$ref.slice(HEADERS.length)]
    : undefined;
  if (referred === undefined) {
    throw new Error(`the description refers to ${header.$ref}, a header it doesn't give`);
  }
  return referred.example;
}

function shownAnswer(id: string, responses: Responses, headers: OwnHeaders): ShownAnswer {
  const address = exampleOf(responses['302']?.headers?.['Location'], headers);
  if (typeof address === 'string') return { kind: 'redirect', example: new URL(address).href };
  const content = (responses['200'] ?? responses['201'])?.content ?? {};
  const lines = content['application/x-ndjson']?.example;
  if (typeof lines === 'string') return { kind: 'lines', example: lines };
  const json = content['application/json'];
  if (json !== undefined) return { kind: 'json', example: json.example };
  throw new Error(`the description shows no answer of ${id}`);
}

const description = Description.parse(
  JSON.parse(readFileSync(new URL('../../openapi.json', import.meta.url), 'utf8')),
);

/** Every operation the description describes that the client has, in its order. */
export const DESCRIBED: readonly DescribedOperation[] = Object.entries(description.paths).flatMap(
  ([path, methods]) =>
    Object.entries(methods)
      .filter(([, operation]) => !PINNING_IDS.has(operation.operationId))
      .map(([method, operation]) => ({
        id: operation.operationId,
        method,
        path,
        ids: operation.parameters.flatMap((parameter) =>
          parameter.in === 'path' && parameter.name !== undefined ? [parameter.name] : [],
        ),
        hasIdempotencyKey: operation.parameters.some(
          (parameter) => parameter.$ref === IDEMPOTENCY_KEY,
        ),
        answer: shownAnswer(
          operation.operationId,
          operation.responses,
          description.components.headers,
        ),
      })),
);

/** The operation the description names `id`. */
export function described(id: string): DescribedOperation {
  const found = DESCRIBED.find((operation) => operation.id === id);
  if (found === undefined) throw new Error(`the description describes no operation ${id}`);
  return found;
}

/** The JSON an operation's example answer shows. */
export function jsonExample(id: string): unknown {
  const { answer } = described(id);
  if (answer.kind !== 'json') throw new Error(`${id}'s answer is ${answer.kind}, not JSON`);
  return answer.example;
}

/** The JSON lines an operation's example answer shows. */
export function linesExample(id: string): string {
  const { answer } = described(id);
  if (answer.kind !== 'lines') throw new Error(`${id}'s answer is ${answer.kind}, not lines`);
  return answer.example;
}
