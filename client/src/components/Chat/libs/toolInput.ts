/** A value an app is sent or gave, as plain text. */
export const asText = (value: unknown) =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? '');

/** What an app is sent, by name; one that is not an object has no names to show. */
export function sentValues(input: unknown): { name: string | null; value: string }[] {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    return Object.entries(input).map(([name, value]) => ({ name, value: asText(value) }));
  }
  const empty = input === null || input === '' || (Array.isArray(input) && input.length === 0);
  return input === undefined || empty ? [] : [{ name: null, value: asText(input) }];
}
