import { z } from 'zod';
import { TYPE_KEYWORDS_MAX, TypeKeyword } from './keywords.js';
import { NameShown, PrincipalRef, Ulid } from './primitives.js';
import { EndingCount, RetentionRule } from './retention.js';
export const DOC_TYPES_MAX = 200;
export const DOC_TYPE_NAME_MAX = 100;
export const DocTypeName = z.string().trim().min(1).max(DOC_TYPE_NAME_MAX);
export type DocTypeName = z.infer<typeof DocTypeName>;
export const DocType = z.object({ id: Ulid, name: DocTypeName });
export type DocType = z.infer<typeof DocType>;
export const ListedDocType = DocType.extend({
  keywords: z.array(TypeKeyword).max(TYPE_KEYWORDS_MAX),
});
export type ListedDocType = z.infer<typeof ListedDocType>;
export const DocTypes = z.object({ types: z.array(ListedDocType).max(DOC_TYPES_MAX) });
export type DocTypes = z.infer<typeof DocTypes>;
export const CountedDocType = ListedDocType.extend({
  file_count: z.number().int().nonnegative(),
  retention: RetentionRule.nullable(),
});
export type CountedDocType = z.infer<typeof CountedDocType>;
export const CountedDocTypes = z.object({ types: z.array(CountedDocType).max(DOC_TYPES_MAX) });
export type CountedDocTypes = z.infer<typeof CountedDocTypes>;
export const NameDocType = z.object({ name: DocTypeName });
export type NameDocType = z.infer<typeof NameDocType>;
export const SetDocTypeRetention = z.object({
  retention: RetentionRule.nullable(),
  ending_count: EndingCount.optional(),
});
export type SetDocTypeRetention = z.infer<typeof SetDocTypeRetention>;
export const NewFileTypes = z.enum(['manual', 'suggest', 'rules', 'automatic']);
export type NewFileTypes = z.infer<typeof NewFileTypes>;
export const NewFileTypesSetting = z.strictObject({ new_file_types: NewFileTypes });
export type NewFileTypesSetting = z.infer<typeof NewFileTypesSetting>;
export const NewFileTypesRead = NewFileTypesSetting.extend({ offers_automatic: z.boolean() });
export type NewFileTypesRead = z.infer<typeof NewFileTypesRead>;
export const TypeWay = z.enum([
  'person',
  'key',
  'folder_default',
  'email_rule',
  'import',
  'rule',
  'classifier',
]);
export type TypeWay = z.infer<typeof TypeWay>;
export const TypeGivenBy = z.discriminatedUnion('by', [
  z.strictObject({ by: z.literal('person'), principal: PrincipalRef }),
  z.strictObject({ by: z.literal('key'), principal: PrincipalRef }),
  z.strictObject({ by: z.literal('folder_default') }),
  z.strictObject({ by: z.literal('email_rule') }),
  z.strictObject({ by: z.literal('import') }),
  z.strictObject({ by: z.literal('rule') }),
  z.strictObject({ by: z.literal('classifier') }),
]);
export type TypeGivenBy = z.infer<typeof TypeGivenBy>;
export const TypeSetBy = z.object({ by: TypeWay, name: NameShown });
export type TypeSetBy = z.infer<typeof TypeSetBy>;
