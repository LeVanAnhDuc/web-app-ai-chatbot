const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Postgres bigint: anything above it would be a 500, not an empty page. */
const SEQ_MAX = 9_223_372_036_854_775_807n;

/** "Older than `seq`", tied to the conversation it was issued for. */
export interface MessageCursor {
  conversationId: string;
  seq: bigint;
}

/** Opaque page cursor, the only form in which `seq` leaves the server. */
export function encodeMessageCursor(c: MessageCursor): string {
  return Buffer.from(
    JSON.stringify({ c: c.conversationId, s: c.seq.toString() }),
  ).toString('base64url');
}

/** Null for anything that is not a cursor this module produced. */
export function decodeMessageCursor(value: string): MessageCursor | null {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
    const raw: unknown = JSON.parse(Buffer.from(value, 'base64url').toString());
    if (typeof raw !== 'object' || raw === null) return null;
    const { c, s } = raw as Record<string, unknown>;
    if (typeof c !== 'string' || typeof s !== 'string') return null;
    if (!UUID.test(c) || !/^\d{1,19}$/.test(s)) return null;
    const seq = BigInt(s);
    return seq <= SEQ_MAX ? { conversationId: c, seq } : null;
  } catch {
    return null;
  }
}
