/** A value an app is sent or gave, as plain text. */
export const asText = (value: unknown) =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? '');

// Control characters except tab and newline, zero-width and direction marks, bidi controls, BOM.
const HIDDEN =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/**
 * Writes out characters that cannot be seen or that reorder the text around them, so what is
 * read is what is sent. In JSON the result means the same.
 */
export const revealHidden = (text: string) =>
  text.replace(HIDDEN, (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);

/** What an app is sent, by name; one that is not an object has no names to show. */
export function sentValues(input: unknown): { name: string | null; value: string }[] {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    return Object.entries(input).map(([name, value]) => ({ name, value: asText(value) }));
  }
  const empty = input === null || input === '' || (Array.isArray(input) && input.length === 0);
  return input === undefined || empty ? [] : [{ name: null, value: asText(input) }];
}
