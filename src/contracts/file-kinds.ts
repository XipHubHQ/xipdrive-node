import { z } from 'zod';
import type { MediaType } from './primitives.js';
export const FileKind = z.enum(['pdf', 'doc', 'sheet', 'image', 'zip', 'mail']);
export type FileKind = z.infer<typeof FileKind>;
export const IMAGE_TYPE_PREFIX = 'image/';
const KINDS: ReadonlyMap<MediaType, FileKind> = new Map<MediaType, FileKind>([
  ['application/pdf', 'pdf'],
  ['application/msword', 'doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.template', 'doc'],
  ['application/vnd.ms-word.document.macroenabled.12', 'doc'],
  ['application/vnd.ms-excel', 'sheet'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'sheet'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.template', 'sheet'],
  ['application/vnd.ms-excel.sheet.macroenabled.12', 'sheet'],
  ['application/vnd.oasis.opendocument.spreadsheet', 'sheet'],
  ['text/csv', 'sheet'],
  ['application/zip', 'zip'],
  ['application/x-zip-compressed', 'zip'],
  ['message/rfc822', 'mail'],
  ['application/vnd.ms-outlook', 'mail'],
]);
export function kindOf(mediaType: MediaType): FileKind | null {
  if (mediaType.startsWith(IMAGE_TYPE_PREFIX)) return 'image';
  return KINDS.get(mediaType) ?? null;
}
export function mediaTypesOf(kind: FileKind): readonly MediaType[] {
  return [...KINDS].flatMap(([mediaType, each]) => (each === kind ? [mediaType] : []));
}
