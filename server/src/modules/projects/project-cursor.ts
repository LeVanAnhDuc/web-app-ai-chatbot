import { decodeCursor, encodeCursor } from '../conversations/cursor.js';

/** Place of the last project of a page in "newest update first" order. */
export interface ProjectCursor {
  updatedAt: Date;
  id: string;
}

// The same instant + id encoding as the history list.
export function encodeProjectCursor({ updatedAt, id }: ProjectCursor): string {
  return encodeCursor({ lastMessageAt: updatedAt, id });
}

/** Null for anything that is not a cursor this module produced. */
export function decodeProjectCursor(s: string): ProjectCursor | null {
  const place = decodeCursor(s);
  return place && { updatedAt: place.lastMessageAt, id: place.id };
}
