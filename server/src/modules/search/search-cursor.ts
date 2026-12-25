import { decodeCursor } from '../conversations/cursor.js';
import type { Cursor } from '../conversations/cursor.js';

/** The groups of the result list, in the order they are listed. */
export const SEARCH_KINDS = ['project', 'title', 'message'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/**
 * The last row of a page: its group, and its place inside that group. For a project,
 * `lastMessageAt` holds its `updatedAt`.
 */
export interface SearchCursor extends Cursor {
  kind: SearchKind;
}

export function encodeSearchCursor(c: SearchCursor): string {
  return Buffer.from(
    JSON.stringify({
      kind: c.kind,
      lastMessageAt: c.lastMessageAt.toISOString(),
      id: c.id,
    }),
  ).toString('base64url');
}

/** Null for anything that is not a cursor this module produced. */
export function decodeSearchCursor(s: string): SearchCursor | null {
  // Same encoding and same fields as the history cursor, plus the group.
  const place = decodeCursor(s);
  if (!place) return null;
  const { kind } = JSON.parse(Buffer.from(s, 'base64url').toString()) as {
    kind?: unknown;
  };
  const known = SEARCH_KINDS.find((k) => k === kind);
  return known ? { kind: known, ...place } : null;
}
