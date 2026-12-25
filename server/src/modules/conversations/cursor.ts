const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export interface Cursor {
  lastMessageAt: Date;
  id: string;
}

/** Opaque page cursor: base64url of `{ lastMessageAt (ISO ms), id }`. */
export function encodeCursor(c: Cursor): string {
  return Buffer.from(
    JSON.stringify({ lastMessageAt: c.lastMessageAt.toISOString(), id: c.id }),
  ).toString('base64url');
}

/** Null for anything that is not a cursor this module produced. */
export function decodeCursor(s: string): Cursor | null {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
    const raw: unknown = JSON.parse(Buffer.from(s, 'base64url').toString());
    if (typeof raw !== 'object' || raw === null) return null;
    const { lastMessageAt, id } = raw as Record<string, unknown>;
    if (typeof lastMessageAt !== 'string' || typeof id !== 'string')
      return null;
    if (!ISO_MS.test(lastMessageAt) || !UUID.test(id)) return null;
    const date = new Date(lastMessageAt);
    if (Number.isNaN(date.getTime())) return null;
    return { lastMessageAt: date, id };
  } catch {
    return null;
  }
}
