import { Injectable } from '@nestjs/common';
import type { SearchHit, SearchPage } from '@ai-chatbot/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { searchTerms } from './normalize.js';
import { decodeSearchCursor, encodeSearchCursor } from './search-cursor.js';
import type { SearchCursor } from './search-cursor.js';
import { findMatches, makeSnippet } from './snippet.js';

interface TitleRow {
  id: string;
  title: string;
  lastMessageAt: Date;
}

interface MessageRow extends TitleRow {
  messageId: string;
  role: 'user' | 'assistant';
  parts: { type: string; text?: string }[];
}

/** `column` contains every term. `%`, `_` and `\` in a term are plain characters. */
function containsAll(column: Prisma.Sql, terms: string[]): Prisma.Sql {
  // One LIKE per term, not LIKE ALL(array): only the former can use the trigram index.
  return Prisma.join(
    terms.map((term) => {
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      return Prisma.sql`${column} LIKE ${pattern}`;
    }),
    ' AND ',
  );
}

const TITLE = Prisma.sql`c."titleSearch"`;
const TEXT = Prisma.sql`m."searchText"`;

/** Rows after `place` in "newest first" order; everything when there is no place yet. */
function after(place: SearchCursor | null): Prisma.Sql {
  if (!place) return Prisma.empty;
  // Bound as a Date, not as an ISO string: the pg adapter reads and writes timestamps
  // without their offset, so only its own encoding compares equal to what it stored.
  return Prisma.sql`AND (c."lastMessageAt", c.id) < (${place.lastMessageAt}, ${place.id}::uuid)`;
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One page of the user's conversations that contain every word of `q`: those whose title
   * does, then those with a message that does, newest first in each group. Only the user's
   * own rows are ever read.
   */
  async search(
    userId: string,
    opts: { q: string; cursor?: string; limit: number },
  ): Promise<SearchPage> {
    const terms = searchTerms(opts.q);
    // Only accents: no word to look for, which must not mean "matches everything".
    if (terms.length === 0) return { items: [], nextCursor: null };
    const place = opts.cursor ? decodeSearchCursor(opts.cursor) : null;

    // One row more than the page, to know whether another page exists.
    const want = opts.limit + 1;
    const inMessages = place?.kind === 'message';
    const titles = inMessages
      ? []
      : await this.titles(userId, terms, place, want);
    const messages =
      titles.length < want
        ? await this.messages(
            userId,
            terms,
            inMessages ? place : null,
            want - titles.length,
          )
        : [];

    const rows = [
      ...titles.map((row) => ({ row, hit: titleHit(row, terms) })),
      ...messages.map((row) => ({ row, hit: messageHit(row, terms) })),
    ];
    const page = rows.slice(0, opts.limit);
    const last = page.at(-1);
    return {
      items: page.map((r) => r.hit),
      nextCursor:
        rows.length > opts.limit && last
          ? encodeSearchCursor({
              kind: last.hit.kind,
              lastMessageAt: last.row.lastMessageAt,
              id: last.row.id,
            })
          : null,
    };
  }

  private titles(
    userId: string,
    terms: string[],
    place: SearchCursor | null,
    take: number,
  ): Promise<TitleRow[]> {
    return this.prisma.$queryRaw<TitleRow[]>`
      SELECT c.id, c.title, c."lastMessageAt"
      FROM "Conversation" c
      WHERE c."userId" = ${userId}::uuid
        AND ${containsAll(TITLE, terms)}
        ${after(place)}
      ORDER BY c."lastMessageAt" DESC, c.id DESC
      LIMIT ${take}`;
  }

  /** The newest matching message of each conversation that the title group does not show. */
  private messages(
    userId: string,
    terms: string[],
    place: SearchCursor | null,
    take: number,
  ): Promise<MessageRow[]> {
    return this.prisma.$queryRaw<MessageRow[]>`
      SELECT c.id, c.title, c."lastMessageAt",
             hit.id AS "messageId", hit.role::text AS role, hit.parts
      FROM "Conversation" c
      CROSS JOIN LATERAL (
        SELECT m.id, m.role, m.parts
        FROM "Message" m
        WHERE m."conversationId" = c.id AND ${containsAll(TEXT, terms)}
        ORDER BY m.seq DESC
        LIMIT 1
      ) hit
      WHERE c."userId" = ${userId}::uuid
        AND NOT (${containsAll(TITLE, terms)})
        ${after(place)}
      ORDER BY c."lastMessageAt" DESC, c.id DESC
      LIMIT ${take}`;
  }
}

function titleHit(row: TitleRow, terms: string[]): SearchHit {
  return {
    kind: 'title',
    id: row.id,
    title: row.title,
    lastMessageAt: row.lastMessageAt.toISOString(),
    matches: findMatches(row.title, terms),
  };
}

function messageHit(row: MessageRow, terms: string[]): SearchHit {
  const text = row.parts.map((p) => p.text ?? '').join('');
  const snippet = makeSnippet(text, terms);
  return {
    kind: 'message',
    id: row.id,
    title: row.title,
    lastMessageAt: row.lastMessageAt.toISOString(),
    messageId: row.messageId,
    role: row.role,
    snippet: snippet.text,
    matches: snippet.matches,
  };
}
