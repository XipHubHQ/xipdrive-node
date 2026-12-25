import type { NameRule } from './refusals.js';
export const MAX_NAME_BYTES = 255;
export const RESERVED_CHARACTERS = /[<>:"|?*]/;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
const encoder = new TextEncoder();
export function brokenNameRule(raw: string): NameRule | null {
  const name = raw.normalize('NFC');
  if (name.length === 0) return 'empty';
  if (name === '.' || name === '..') return 'dot_name';
  if (name.includes('/') || name.includes('\\')) return 'separator';
  if (hasControlCharacter(name)) return 'control_character';
  if (RESERVED_CHARACTERS.test(name)) return 'reserved_character';
  if (name.endsWith(' ') || name.endsWith('.')) return 'trailing_space_or_dot';
  if (encoder.encode(name).length > MAX_NAME_BYTES) return 'too_long';
  return isReservedName(name) ? 'reserved_name' : null;
}
export function nameKey(name: string): string {
  return name.normalize('NFC').toLowerCase();
}
export function hasControlCharacter(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
export function stemOf(name: string): string {
  return name.split('.')[0] ?? name;
}
export function isReservedName(name: string): boolean {
  return RESERVED_NAMES.test(stemOf(name).toLowerCase());
}
