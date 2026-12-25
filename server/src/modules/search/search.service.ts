import { Injectable } from '@nestjs/common';
import { partsText } from '@ai-chatbot/shared';
import type { ProjectRef, SearchHit, SearchPage } from '@ai-chatbot/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { searchTerms } from './normalize.js';
import {
  decodeSearchCursor,
  encodeSearchCursor,
  SEARCH_KINDS,
} from './search-cursor.js';
import type { SearchCursor, SearchKind } from './search-cursor.js';
import { findMatches, makeSnippet } from './snippet.js';

interface ProjectRow {
  id: string;
  name: string;
  updatedAt: Date;
  conversationCount: number;
}

interface TitleRow {
  id: string;
  title: string;
  lastMessageAt: Date;
  projectId: string | null;
  projectName: string | null;
}

interface MessageRow extends TitleRow {
  messageId: string;
  role: 'user' | 'assistant';
  parts: { type: string; text?: string }[];
}

/** `column` contains every term. `%`, `_` and `\` in a term are plain characters. */
export function containsAll(column: Prisma.Sql, terms: string[]): Prisma.Sql {
  // One LIKE per term, not LIKE ALL(array): only the former can use the trigram index.
  return Prisma.join(
    terms.map((term) => {
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      return Prisma.sql`${column} LIKE ${pattern}`;
    }),
    ' AND ',
  );
}

const NAME = Prisma.sql`p."nameSearch"`;
const TITLE = Prisma.sql`c."titleSearch"`;
const TEXT = Prisma.sql`m."searchText"`;

/** Rows after `place` in "newest first" order; everything when there is no place yet. */
function after(
  place: SearchCursor | null,
  columns = Prisma.sql`c."lastMessageAt", c.id`,
): Prisma.Sql {
  if (!place) return Prisma.empty;
  // Bound as a Date, not as an ISO string: the pg adapter reads and writes timestamps
  // without their offset, so only its own encoding compares equal to what it stored.
  return Prisma.sql`AND (${columns}) < (${place.lastMessageAt}, ${place.id}::uuid)`;
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One page of what contains every word of `q`: projects by name, then conversations
   * whose title does, then those with a message that does, newest first in each group.
   * Only the user's own rows are ever read.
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
    const from = place ? SEARCH_KINDS.indexOf(place.kind) : 0;
    const rows: { hit: SearchHit; at: Date }[] = [];
    for (const kind of SEARCH_KINDS.slice(from)) {
      const left = want - rows.length;
      if (left === 0) break;
      const start = place?.kind === kind ? place : null;
      rows.push(...(await this.group(kind, userId, terms, start, left)));
    }
    const page = rows.slice(0, opts.limit);
    const last = page.at(-1);
    return {
      items: page.map((r) => r.hit),
      nextCursor:
        rows.length > opts.limit && last
          ? encodeSearchCursor({
              kind: last.hit.kind,
              lastMessageAt: last.at,
              id: last.hit.id,
            })
          : null,
    };
  }

  /** The next `take` rows of one group. */
  private async group(
    kind: SearchKind,
    userId: string,
    terms: string[],
    place: SearchCursor | null,
    take: number,
  ): Promise<{ hit: SearchHit; at: Date }[]> {
    if (kind === 'project') {
      const rows = await this.projects(userId, terms, place, take);
      return rows.map((r) => ({ hit: projectHit(r, terms), at: r.updatedAt }));
    }
    if (kind === 'title') {
      const rows = await this.titles(userId, terms, place, take);
      return rows.map((r) => ({
        hit: titleHit(r, terms),
        at: r.lastMessageAt,
      }));
    }
    const rows = await this.messages(userId, terms, place, take);
    return rows.map((r) => ({
      hit: messageHit(r, terms),
      at: r.lastMessageAt,
    }));
  }

  private projects(
    userId: string,
    terms: string[],
    place: SearchCursor | null,
    take: number,
  ): Promise<ProjectRow[]> {
    return this.prisma.$queryRaw<ProjectRow[]>`
      SELECT p.id, p.name, p."updatedAt",
             (SELECT count(*)::int FROM "Conversation" c
              WHERE c."userId" = p."userId" AND c."projectId" = p.id) AS "conversationCount"
      FROM "Project" p
      WHERE p."userId" = ${userId}::uuid
        AND ${containsAll(NAME, terms)}
        ${after(place, Prisma.sql`p."updatedAt", p.id`)}
      ORDER BY p."updatedAt" DESC, p.id DESC
      LIMIT ${take}`;
  }

  private titles(
    userId: string,
    terms: string[],
    place: SearchCursor | null,
    take: number,
  ): Promise<TitleRow[]> {
    return this.prisma.$queryRaw<TitleRow[]>`
      SELECT c.id, c.title, c."lastMessageAt",
             c."projectId", p.name AS "projectName"
      FROM "Conversation" c
      LEFT JOIN "Project" p ON p.id = c."projectId"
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
             c."projectId", p.name AS "projectName",
             hit.id AS "messageId", hit.role::text AS role, hit.parts
      FROM "Conversation" c
      LEFT JOIN "Project" p ON p.id = c."projectId"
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

function projectHit(row: ProjectRow, terms: string[]): SearchHit {
  return {
    kind: 'project',
    id: row.id,
    name: row.name,
    matches: findMatches(row.name, terms),
    conversationCount: row.conversationCount,
  };
}

const projectOf = (row: TitleRow): ProjectRef | null =>
  row.projectId && row.projectName !== null
    ? { id: row.projectId, name: row.projectName }
    : null;

function titleHit(row: TitleRow, terms: string[]): SearchHit {
  return {
    kind: 'title',
    id: row.id,
    title: row.title,
    lastMessageAt: row.lastMessageAt.toISOString(),
    project: projectOf(row),
    matches: findMatches(row.title, terms),
  };
}

function messageHit(row: MessageRow, terms: string[]): SearchHit {
  const text = partsText(row.parts);
  const snippet = makeSnippet(text, terms);
  return {
    kind: 'message',
    id: row.id,
    title: row.title,
    lastMessageAt: row.lastMessageAt.toISOString(),
    project: projectOf(row),
    messageId: row.messageId,
    role: row.role,
    snippet: snippet.text,
    matches: snippet.matches,
  };
}
