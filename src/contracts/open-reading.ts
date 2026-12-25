import { z } from 'zod';
const UNREAD = Symbol('unread');
export function safeReadAnswer<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.ZodSafeParseResult<z.output<Schema>> {
  const strict = schema.safeParse(value);
  if (strict.success) return strict;
  const open = readOpen(schema, value);
  return open === UNREAD ? strict : { success: true, data: open as z.output<Schema> };
}
export function readAnswer<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.output<Schema> {
  const read = safeReadAnswer(schema, value);
  if (!read.success) throw read.error;
  return read.data;
}
function readOpen(schema: z.core.$ZodType, value: unknown): unknown {
  if (typeof value === 'number' && !Number.isFinite(value)) return UNREAD;
  const { def } = (schema as z.core.$ZodTypes)._zod;
  switch (def.type) {
    case 'string':
    case 'number':
    case 'boolean':
      return typeof value === def.type ? value : UNREAD;
    case 'null':
      return value === null ? value : UNREAD;
    case 'unknown':
      return value;
    case 'enum':
      return ofTypeAmong(value, Object.values(def.entries));
    case 'literal':
      return ofTypeAmong(value, def.values);
    case 'object':
      return readMembers(def, value);
    case 'array':
      return Array.isArray(value)
        ? allRead(value.map((each) => readOpen(def.element, each)))
        : UNREAD;
    case 'record':
      return readEntries(def.valueType, value);
    case 'union':
      return readUnion(def, value);
    case 'optional':
      return value === undefined ? value : readOpen(def.innerType, value);
    case 'nullable':
      return value === null ? value : readOpen(def.innerType, value);
    case 'default':
      return value === undefined ? def.defaultValue : readOpen(def.innerType, value);
    default:
      return UNREAD;
  }
}
function ofTypeAmong(value: unknown, listed: readonly unknown[]): unknown {
  return listed.some((each) => typeof each === typeof value && (each === null) === (value === null))
    ? value
    : UNREAD;
}
function readMembers(def: z.core.$ZodObjectDef, value: unknown): unknown {
  if (!isRecord(value)) return UNREAD;
  const rest = def.catchall?._zod.def.type;
  const read: Record<string, unknown> = rest === 'unknown' ? { ...value } : {};
  for (const [name, member] of Object.entries(def.shape)) {
    const each = readOpen(member, value[name]);
    if (each === UNREAD) return UNREAD;
    if (each !== undefined || name in value) read[name] = each;
  }
  return read;
}
function readEntries(member: z.core.$ZodType, value: unknown): unknown {
  if (!isRecord(value)) return UNREAD;
  const entries = Object.entries(value).map(
    ([name, each]) => [name, readOpen(member, each)] as const,
  );
  return entries.some(([, each]) => each === UNREAD) ? UNREAD : Object.fromEntries(entries);
}
function readUnion(def: z.core.$ZodUnionDef, value: unknown): unknown {
  const { discriminator } = def as Partial<z.core.$ZodDiscriminatedUnionDef>;
  const members = def.options.map((option) => ({
    option,
    tells: tellingMembers(option, discriminator),
  }));
  if (members.some(({ tells }) => tells.length === 0)) return readFirst(def.options, value);
  if (!isRecord(value)) return UNREAD;
  const told = (fits: (member: z.core.$ZodType, sent: unknown) => boolean) =>
    members.find(({ tells }) => tells.every(([name, member]) => fits(member, value[name])));
  const named = told((member, sent) => z.safeParse(member, sent).success);
  if (named !== undefined) return readOpen(named.option, value);
  return told((member, sent) => readOpen(member, sent) !== UNREAD) === undefined ? UNREAD : value;
}
function tellingMembers(
  option: z.core.$ZodType,
  discriminator: string | undefined,
): [string, z.core.$ZodType][] {
  const { def } = (option as z.core.$ZodTypes)._zod;
  if (def.type !== 'object') return [];
  return Object.entries(def.shape).filter(([name, member]) =>
    discriminator === undefined ? member._zod.def.type === 'literal' : name === discriminator,
  );
}
function readFirst(options: readonly z.core.$ZodType[], value: unknown): unknown {
  for (const option of options) {
    const strict = z.safeParse(option, value);
    if (strict.success) return strict.data;
  }
  for (const option of options) {
    const open = readOpen(option, value);
    if (open !== UNREAD) return open;
  }
  return UNREAD;
}
function allRead(values: readonly unknown[]): unknown {
  return values.includes(UNREAD) ? UNREAD : values;
}
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
