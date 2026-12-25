/** A value an app is sent or gave, as plain text. */
export const asText = (value: unknown) =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? '');

// Control characters except tab and newline, line and paragraph separators, and everything
// Unicode says is drawn as nothing: zero-width and direction marks, bidi controls, tags, fillers.
// Not where they make up an emoji: its variation selector, that of a keycap, and its joiner.
const HIDDEN =
  /(?!(?<=\p{Extended_Pictographic})\ufe0f|(?<=[0-9#*])\ufe0f(?=\u20e3)|(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}]\ufe0f?)\u200d(?=\p{Extended_Pictographic}))[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\p{Default_Ignorable_Code_Point}]/gu;

/** As JSON writes it: a pair for a character above U+FFFF. */
const escaped = (char: string) =>
  char
    .split('')
    .map((unit) => `\\u${unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
    .join('');

/**
 * Writes out characters that cannot be seen or that reorder the text around them, so what is
 * read is what is sent. In JSON the result means the same.
 */
export const revealHidden = (text: string) => text.replace(HIDDEN, escaped);

/** What an app is sent, by name; one that is not an object has no names to show. */
export function sentValues(input: unknown): { name: string | null; value: string }[] {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    return Object.entries(input).map(([name, value]) => ({ name, value: asText(value) }));
  }
  const empty = input === null || input === '' || (Array.isArray(input) && input.length === 0);
  return input === undefined || empty ? [] : [{ name: null, value: asText(input) }];
}
