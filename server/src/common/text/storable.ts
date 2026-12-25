const CUT_NOTE = '\n[cut: the result was longer]';

/** PostgreSQL and the providers refuse U+0000 and half of a surrogate pair. */
export function storable(text: string): string {
  return text.replace(/\p{Surrogate}/gu, '').replaceAll('\u0000', '');
}

/** `storable` for every key and string of a JSON value. */
export function storableJson<T>(value: T): T;
export function storableJson(value: unknown): unknown {
  if (typeof value === 'string') return storable(value);
  if (Array.isArray(value)) return value.map((item) => storableJson(item));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      storable(key),
      storableJson(item),
    ]),
  );
}

/** Cleans, cuts, then cleans again in case the cut split a pair. */
export function cut(text: string, max: number): string {
  return storable(storable(text).slice(0, max));
}

/** `cut` that says so when it did; the note counts in `max`. */
export function cutWithNote(text: string, max: number): string {
  const clean = storable(text);
  return clean.length <= max
    ? clean
    : cut(clean, max - CUT_NOTE.length) + CUT_NOTE;
}
