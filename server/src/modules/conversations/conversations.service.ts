import { Injectable } from '@nestjs/common';
import type { UIMessage } from 'ai';
import {
  answerVersion,
  AROUND_BEFORE,
  CONVERSATION_LOAD_LIMIT,
  MESSAGES_PAGE,
  isPickable,
  partsText,
} from '@ai-chatbot/shared';
import type {
  AssistantMetadata,
  ConversationPage,
  ConversationSummary as SharedConversationSummary,
  ErrorCode,
  ProjectRef,
  UserMetadata,
} from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import type { Message, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import {
  declineOpen,
  hasTools,
  withoutProviderData,
} from '../chat/answer-parts.js';
import type { AnswerPart } from '../chat/answer-parts.js';
import { ATTACHMENT_INFO, toInfo } from '../attachments/attachments.service.js';
import { normalizeSearch } from '../search/normalize.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { decodeMessageCursor, encodeMessageCursor } from './message-cursor.js';

function toSharedSummary(row: {
  id: string;
  title: string;
  lastMessageAt: Date;
}): SharedConversationSummary {
  return {
    id: row.id,
    title: row.title,
    lastMessageAt: row.lastMessageAt.toISOString(),
  };
}

export interface StoredAssistant {
  id: string;
  text: string;
  /** The steps of an answer that used tools; `text` is their text. */
  parts?: AnswerPart[];
  modelId: string;
  status: AssistantMetadata['status'];
  errorCode?: ErrorCode;
  /** The model this one stood in for, and what was wrong with it. */
  fallback?: { from: string; code: ErrorCode };
}

/** Database row shape (Date); the wire type is `ConversationSummary` in shared. */
export interface ConversationSummaryRow {
  id: string;
  title: string;
  lastMessageAt: Date;
}

/** The copy of a skill kept on the message that used it (ADR-0008). */
export interface SkillCopy {
  name: string;
  instructions: string;
}

/** A user message to store. */
export interface NewUserMessage {
  id: string;
  text: string;
  skill?: SkillCopy;
  /** Ids of its files; the caller has checked that they may be used. */
  attachments?: string[];
}

/** A message row with what it shows of its files. */
const WITH_FILES = { attachments: ATTACHMENT_INFO } as const;
type MessageRow = Message & {
  attachments: Parameters<typeof toInfo>[0][];
};

export type ChatUIMessage = UIMessage<AssistantMetadata | UserMetadata>;

/** Messages oldest first; `olderCursor` is null when none are older. */
export interface MessagePage {
  messages: ChatUIMessage[];
  olderCursor: string | null;
}

export interface LoadedPage extends MessagePage {
  conversation: ConversationSummaryRow;
}

/**
 * A stored message with all its parts, for the server only: `toPage` takes out what
 * the browser may not see. `seq` never leaves here.
 */
function toUIMessage(row: MessageRow): ChatUIMessage {
  const base = {
    id: row.id,
    parts: row.parts as unknown as ChatUIMessage['parts'],
  };
  if (row.role === 'user') {
    return {
      ...base,
      role: 'user',
      ...(row.skillName || row.attachments.length > 0
        ? {
            metadata: {
              ...(row.skillName ? { skillName: row.skillName } : {}),
              ...(row.attachments.length > 0
                ? { attachments: row.attachments.map(toInfo) }
                : {}),
            },
          }
        : {}),
    };
  }
  return {
    ...base,
    role: 'assistant',
    metadata: {
      modelId: row.modelId ?? '',
      status: row.status,
      ...(row.errorCode ? { errorCode: row.errorCode as ErrorCode } : {}),
      ...(row.fallbackFrom
        ? {
            fallback: {
              from: row.fallbackFrom,
              code: row.fallbackCode as ErrorCode,
            },
          }
        : {}),
      ...(row.compareId
        ? { compare: { id: row.compareId, picked: row.picked } }
        : {}),
    },
  };
}

/** `rows` oldest first; `hasOlder` when messages older than them exist. */
function toPage(
  conversationId: string,
  rows: MessageRow[],
  hasOlder: boolean,
): MessagePage {
  const oldest = rows[0];
  return {
    messages: rows.map(toUIMessage).map((message) => ({
      ...message,
      parts: withoutProviderData(message.parts as AnswerPart[]),
    })),
    olderCursor:
      hasOlder && oldest
        ? encodeMessageCursor({ conversationId, seq: oldest.seq })
        : null,
  };
}

/** Not an answer of a pair that the user did not (or not yet) pick. */
const COUNTS = { OR: [{ compareId: null }, { picked: true }] };

/** Whether two neighbouring messages are the two answers of one pair. */
const samePair = (a?: Message, b?: Message) =>
  a !== undefined && a.compareId !== null && a.compareId === b?.compareId;

/**
 * How many of `newestFirst` make a page of `limit`: one more when the page would
 * otherwise end between the two answers of a pair. `after` is the message that
 * follows them.
 */
function pageLength(
  newestFirst: Message[],
  limit: number,
  after?: Message,
): number {
  const oldest = limit > 0 ? newestFirst[limit - 1] : after;
  return samePair(oldest, newestFirst[limit]) ? limit + 1 : limit;
}

const textParts = (text: string) => [{ type: 'text', text }];

/** One text part, or every step once a tool was used. */
const answerParts = ({ text, parts }: StoredAssistant) =>
  (parts && hasTools(parts) ? parts : textParts(text)) as Prisma.InputJsonValue;

const textOf = (row: Message) =>
  partsText(row.parts as { type: string; text?: string }[]);

const assistantColumns = (msg: StoredAssistant) => ({
  role: 'assistant' as const,
  parts: answerParts(msg),
  searchText: normalizeSearch(msg.text),
  modelId: msg.modelId,
  status: msg.status,
  errorCode: msg.errorCode ?? null,
  fallbackFrom: msg.fallback?.from ?? null,
  fallbackCode: msg.fallback?.code ?? null,
});

const skillColumns = (skill: SkillCopy | undefined) => ({
  skillName: skill?.name ?? null,
  skillInstructions: skill?.instructions ?? null,
});

const toSkillCopy = (row: {
  skillName: string | null;
  skillInstructions: string | null;
}): SkillCopy | undefined =>
  row.skillName && row.skillInstructions
    ? { name: row.skillName, instructions: row.skillInstructions }
    : undefined;

/**
 * Ownership rule: every public method that starts from a request takes `userId`
 * (`findOwned`, `list`, `rename`, `remove`, `loadPage`, `loadAround`,
 * `createWithFirstMessage`, `pickAnswer`, `setPlugin`, `webSearchOf`),
 * and every NEW public method must too. The methods keyed by `conversationId` alone (`findMessage`,
 * `loadContext`, `hasAssistantAfter`, `saveUserMessage`, `replaceFromMessage`, `lastMessage`, `lastUserSkill`,
 * `hasUnseenAfter`, `savePair`, `pendingCompare`, `projectOf`, `pluginsOff`, `setWebSearch`,
 * `putAssistant`, `claimWaiting`) are internal:
 * they trust that the caller has already proven ownership with `findOwned`.
 */
@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Null for an unknown id and for another user's conversation alike. */
  async findOwned(
    userId: string,
    id: string,
  ): Promise<ConversationSummaryRow | null> {
    return this.prisma.conversation.findFirst({
      where: { id, userId },
      select: { id: true, title: true, lastMessageAt: true },
    });
  }

  /** The project the conversation belongs to, null for none; undefined when it is gone. */
  async projectOf(
    conversationId: string,
  ): Promise<ProjectRef | null | undefined> {
    const row = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { project: { select: { id: true, name: true } } },
    });
    return row?.project;
  }

  /** Whether the AI may search the web in it; false for an unknown one. */
  async webSearchOf(userId: string, id: string): Promise<boolean> {
    const row = await this.prisma.conversation.findFirst({
      where: { id, userId },
      select: { webSearch: true },
    });
    return row?.webSearch ?? false;
  }

  async setWebSearch(conversationId: string, on: boolean): Promise<void> {
    await this.prisma.conversation.updateMany({
      where: { id: conversationId, webSearch: !on },
      data: { webSearch: on },
    });
  }

  /** The ids of the apps switched off in the conversation. */
  async pluginsOff(conversationId: string): Promise<string[]> {
    const rows = await this.prisma.conversationPluginOff.findMany({
      where: { conversationId },
      select: { pluginId: true },
      orderBy: { pluginId: 'asc' },
    });
    return rows.map((row) => row.pluginId);
  }

  /** False when the conversation or the app is not the user's. */
  async setPlugin(
    userId: string,
    conversationId: string,
    pluginId: string,
    enabled: boolean,
  ): Promise<boolean> {
    const [conversation, plugin] = await Promise.all([
      this.findOwned(userId, conversationId),
      this.prisma.userPlugin.findFirst({
        where: { id: pluginId, userId },
        select: { id: true },
      }),
    ]);
    if (!conversation || !plugin) return false;
    if (enabled) {
      await this.prisma.conversationPluginOff.deleteMany({
        where: { conversationId, pluginId },
      });
    } else {
      await this.switchOff(userId, conversationId, [pluginId]);
    }
    return true;
  }

  /**
   * One page of the user's conversations, newest first. Keyset pagination on
   * `(lastMessageAt, id)`: a conversation created mid-paging cannot shift or
   * repeat rows. Fetches limit+1 to know whether another page exists. Without
   * `projectId`: only those outside every project.
   */
  async list(
    userId: string,
    opts: { cursor?: string; limit: number; projectId?: string },
  ): Promise<ConversationPage> {
    const after = opts.cursor ? decodeCursor(opts.cursor) : null;
    const rows = await this.prisma.conversation.findMany({
      where: {
        userId,
        projectId: opts.projectId ?? null,
        ...(after
          ? {
              OR: [
                { lastMessageAt: { lt: after.lastMessageAt } },
                { lastMessageAt: after.lastMessageAt, id: { lt: after.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: opts.limit + 1,
      select: { id: true, title: true, lastMessageAt: true },
    });
    const page = rows.slice(0, opts.limit);
    const last = page.at(-1);
    return {
      items: page.map(toSharedSummary),
      nextCursor: rows.length > opts.limit && last ? encodeCursor(last) : null,
    };
  }

  /** Title only: `lastMessageAt` is set by message writes alone (invariants). Null when not the user's. */
  async rename(
    userId: string,
    id: string,
    title: string,
  ): Promise<SharedConversationSummary | null> {
    const { count } = await this.prisma.conversation.updateMany({
      where: { id, userId },
      data: { title, titleSearch: normalizeSearch(title) },
    });
    if (count === 0) return null;
    const row = await this.findOwned(userId, id);
    return row ? toSharedSummary(row) : null;
  }

  /** Hard delete; messages go with it by cascade. False when not the user's. */
  async remove(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.conversation.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }

  /**
   * One page of messages, oldest first: the newest `limit`, or those older than
   * `cursor`. Keyset pagination on `seq`, so messages written between two pages
   * shift nothing. Null when the conversation is not the user's.
   */
  async loadPage(
    userId: string,
    id: string,
    opts: { cursor?: string; limit: number },
  ): Promise<LoadedPage | null> {
    const conversation = await this.findOwned(userId, id);
    if (!conversation) return null;
    let before: bigint | undefined;
    if (opts.cursor) {
      const cursor = decodeMessageCursor(opts.cursor);
      if (cursor?.conversationId !== id) {
        throw new ApiException(400, {
          code: 'VALIDATION_FAILED',
          fields: { cursor: 'REQUIRED' },
        });
      }
      before = cursor.seq;
    }
    return { conversation, ...(await this.pageBefore(id, before, opts.limit)) };
  }

  /**
   * One unbroken run from AROUND_BEFORE messages before `messageId` to the
   * newest, at most CONVERSATION_LOAD_LIMIT long. A message that is gone or
   * further back than that gives the newest page and `aroundFound: false`.
   */
  async loadAround(
    userId: string,
    id: string,
    messageId: string,
  ): Promise<(LoadedPage & { aroundFound: boolean }) | null> {
    const conversation = await this.findOwned(userId, id);
    if (!conversation) return null;
    const target = await this.findMessage(id, messageId);
    const rows = target
      ? await this.prisma.message.findMany({
          where: { conversationId: id, seq: { gte: target.seq } },
          orderBy: { seq: 'asc' },
          take: CONVERSATION_LOAD_LIMIT + 1,
          include: WITH_FILES,
        })
      : [];
    if (!target || rows.length > CONVERSATION_LOAD_LIMIT) {
      const newest = await this.pageBefore(id, undefined, MESSAGES_PAGE);
      return { conversation, ...newest, aroundFound: false };
    }
    const room = Math.min(AROUND_BEFORE, CONVERSATION_LOAD_LIMIT - rows.length);
    const before = await this.prisma.message.findMany({
      where: { conversationId: id, seq: { lt: target.seq } },
      orderBy: { seq: 'desc' },
      take: room + 2,
      include: WITH_FILES,
    });
    const length = pageLength(before, room, rows[0]);
    const shown = [...before.slice(0, length).reverse(), ...rows];
    return {
      conversation,
      ...toPage(id, shown, before.length > length),
      aroundFound: true,
    };
  }

  /**
   * What the AI may read, oldest first: never tied to the page on screen, and
   * never an answer that was not picked.
   */
  async loadContext(conversationId: string): Promise<ChatUIMessage[]> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId, ...COUNTS },
      orderBy: { seq: 'desc' },
      take: CONVERSATION_LOAD_LIMIT,
      include: WITH_FILES,
    });
    return rows.reverse().map(toUIMessage);
  }

  /**
   * The `limit` newest messages older than `before`, one more when that keeps a
   * pair whole; another one tells whether any are left.
   */
  private async pageBefore(
    conversationId: string,
    before: bigint | undefined,
    limit: number,
  ): Promise<MessagePage> {
    const rows = await this.prisma.message.findMany({
      where: {
        conversationId,
        ...(before === undefined ? {} : { seq: { lt: before } }),
      },
      orderBy: { seq: 'desc' },
      take: limit + 2,
      include: WITH_FILES,
    });
    const length = pageLength(rows, limit);
    return toPage(
      conversationId,
      rows.slice(0, length).reverse(),
      rows.length > length,
    );
  }

  /** Message ids are only unique inside their conversation. */
  async findMessage(
    conversationId: string,
    id: string,
  ): Promise<{
    conversationId: string;
    seq: bigint;
    role: 'user' | 'assistant';
  } | null> {
    return this.prisma.message.findUnique({
      where: { conversationId_id: { conversationId, id } },
      select: { conversationId: true, seq: true, role: true },
    });
  }

  /**
   * A new conversation and its first message, all or nothing: no empty shell on
   * failure. Of `pluginsOff` only the user's own apps are stored.
   */
  async createWithFirstMessage(
    userId: string,
    id: string,
    title: string,
    msg: NewUserMessage,
    projectId?: string,
    pluginsOff: string[] = [],
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.conversation.create({
        data: {
          id,
          userId,
          projectId,
          title,
          titleSearch: normalizeSearch(title),
          lastMessageAt: new Date(),
        },
      }),
      this.insertUser(id, msg),
      ...(pluginsOff.length > 0
        ? [this.switchOff(userId, id, pluginsOff)]
        : []),
    ]);
  }

  async hasAssistantAfter(
    conversationId: string,
    seq: bigint,
  ): Promise<boolean> {
    const row = await this.prisma.message.findFirst({
      where: { conversationId, role: 'assistant', seq: { gt: seq } },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * The user goes on without deciding: when the newest answer waits, it is complete
   * with the message, and its open calls count as declined. Call it inside the
   * conversation lock.
   */
  async saveUserMessage(
    conversationId: string,
    msg: NewUserMessage,
  ): Promise<void> {
    const last = await this.prisma.message.findFirst({
      where: { conversationId, role: 'assistant', ...COUNTS },
      orderBy: { seq: 'desc' },
      select: { id: true, status: true, parts: true },
    });
    const declined =
      last?.status === 'waiting'
        ? declineOpen(last.parts as unknown as AnswerPart[])
        : undefined;
    await this.prisma.$transaction([
      ...(declined
        ? [this.endWaiting(conversationId, last!.id, declined, 'complete')]
        : []),
      this.insertUser(conversationId, msg),
      this.touch(conversationId),
    ]);
  }

  /**
   * Edit: `targetId` and every message after it give way to `msg`, all or
   * nothing. `keepSkill` hands the target's skill copy to `msg` as it was stored
   * (ADR-0008). `missing` (nothing changed) when the target is not there. Call
   * it inside the conversation lock.
   */
  async replaceFromMessage(
    conversationId: string,
    targetId: string,
    msg: NewUserMessage,
    keepSkill = false,
  ): Promise<'replaced' | 'missing'> {
    const target = await this.prisma.message.findUnique({
      where: { conversationId_id: { conversationId, id: targetId } },
      select: { seq: true, skillName: true, skillInstructions: true },
    });
    if (!target) return 'missing';
    const skill = keepSkill ? toSkillCopy(target) : msg.skill;
    await this.prisma.$transaction([
      // Those the new message keeps must not go with the old one.
      this.prisma.attachment.updateMany({
        where: {
          id: { in: msg.attachments ?? [] },
          conversationId,
          messageId: targetId,
        },
        data: { conversationId: null, messageId: null },
      }),
      this.prisma.message.deleteMany({
        where: { conversationId, seq: { gte: target.seq } },
      }),
      this.insertUser(conversationId, { ...msg, skill }),
      this.touch(conversationId),
    ]);
    return 'replaced';
  }

  /**
   * Two answers to one question, both or neither, waiting for the user to pick.
   * They are found by no search until then (invariant 22).
   */
  async savePair(
    conversationId: string,
    compareId: string,
    pair: [StoredAssistant, StoredAssistant],
  ): Promise<void> {
    await this.prisma.$transaction([
      this.insertAssistant(conversationId, pair[0], compareId),
      this.insertAssistant(conversationId, pair[1], compareId),
      this.touch(conversationId),
    ]);
  }

  /** The pair the user still has to pick from, if any. */
  async pendingCompare(conversationId: string): Promise<string | null> {
    const row = await this.prisma.message.findFirst({
      where: { conversationId, compareId: { not: null }, picked: null },
      select: { compareId: true },
    });
    return row?.compareId ?? null;
  }

  /**
   * Goes on with one answer of a pair. The first pick wins: `taken` when the
   * other answer was picked before. Null when the user has no such pair.
   */
  async pickAnswer(
    userId: string,
    conversationId: string,
    compareId: string,
    messageId: string,
  ): Promise<'picked' | 'taken' | 'not-pickable' | null> {
    if (!(await this.findOwned(userId, conversationId))) return null;
    const pair = await this.prisma.message.findMany({
      where: { conversationId, compareId },
    });
    if (pair.length === 0) return null;
    const row = pair.find((m) => m.id === messageId);
    const text = row ? textOf(row) : '';
    if (!row || !isPickable({ status: row.status, text })) {
      return 'not-pickable';
    }
    // One statement over both rows: of two picks at the same time, the second
    // waits for the first and then finds nothing left to update.
    const updated = await this.prisma.$executeRaw`
      UPDATE "Message"
      SET picked = (id = ${messageId}),
          "searchText" = CASE WHEN id = ${messageId} THEN ${normalizeSearch(text)} ELSE '' END
      WHERE "conversationId" = ${conversationId}::uuid
        AND "compareId" = ${compareId}::uuid
        AND picked IS NULL`;
    if (updated > 0) return 'picked';
    const now = await this.prisma.message.findUnique({
      where: { conversationId_id: { conversationId, id: messageId } },
      select: { picked: true },
    });
    if (!now) return null; // the question was edited meanwhile
    return now.picked ? 'picked' : 'taken';
  }

  /**
   * Stores the state of an answer that is still being written, or its end: inserts
   * it, or updates the one with its id. `replaces` takes the old answer - both, when
   * it was picked from a pair - away in the same transaction. Call it inside the
   * conversation lock.
   */
  async putAssistant(
    conversationId: string,
    msg: StoredAssistant,
    replaces?: string,
  ): Promise<void> {
    const old =
      replaces === undefined
        ? null
        : await this.prisma.message.findUnique({
            where: { conversationId_id: { conversationId, id: replaces } },
            select: { compareId: true },
          });
    await this.prisma.$transaction([
      ...(replaces === undefined
        ? []
        : [
            this.prisma.message.deleteMany({
              where: {
                conversationId,
                role: 'assistant',
                ...(old?.compareId
                  ? { compareId: old.compareId }
                  : { id: replaces }),
              },
            }),
          ]),
      this.prisma.message.upsert({
        where: { conversationId_id: { conversationId, id: msg.id } },
        create: { ...assistantColumns(msg), id: msg.id, conversationId },
        update: assistantColumns(msg),
      }),
      this.touch(conversationId),
    ]);
  }

  /**
   * Takes the waiting answer for one approval (ADR-0019): stores `parts` and makes it
   * `stopped`, what is left if the process dies now. Only when it still waits: true
   * for exactly one caller, who alone may run its calls.
   */
  async claimWaiting(
    conversationId: string,
    messageId: string,
    parts: AnswerPart[],
  ): Promise<boolean> {
    const { count } = await this.endWaiting(
      conversationId,
      messageId,
      parts,
      'stopped',
    );
    return count > 0;
  }

  /** One statement: of two at the same time, the second finds nothing that waits. */
  private endWaiting(
    conversationId: string,
    id: string,
    parts: AnswerPart[],
    status: 'stopped' | 'complete',
  ) {
    return this.prisma.message.updateMany({
      where: { conversationId, id, status: 'waiting' },
      data: {
        parts: parts as unknown as Prisma.InputJsonValue,
        searchText: normalizeSearch(partsText(parts)),
        status,
      },
    });
  }

  /** An answer that was not picked is never the last message. */
  async lastMessage(conversationId: string): Promise<{
    id: string;
    role: 'user' | 'assistant';
    status: AssistantMetadata['status'];
    modelId: string | null;
    parts: AnswerPart[];
  } | null> {
    const row = await this.prisma.message.findFirst({
      where: { conversationId, ...COUNTS },
      orderBy: { seq: 'desc' },
      select: {
        id: true,
        role: true,
        status: true,
        modelId: true,
        parts: true,
      },
    });
    return row && { ...row, parts: row.parts as unknown as AnswerPart[] };
  }

  /** The skill copy of the newest user message - the one being answered. */
  async lastUserSkill(conversationId: string): Promise<SkillCopy | undefined> {
    const row = await this.prisma.message.findFirst({
      where: { conversationId, role: 'user' },
      orderBy: { seq: 'desc' },
      select: { skillName: true, skillInstructions: true },
    });
    return row ? toSkillCopy(row) : undefined;
  }

  /**
   * True when a message after `seq` is not in `known`. One stopped or failed
   * answer right after a known user message (or the one at `seq`) does not
   * count: the client may have lost that stream before the answer's id arrived.
   * An answer of a pair always counts, and so does one that used tools: it may wait
   * for the user, or have changed something in an app. Such an answer is only known
   * in its present version (`answerVersion`): `versions` has those the client saw.
   */
  async hasUnseenAfter(
    conversationId: string,
    seq: bigint,
    known: string[],
    versions: Record<string, string> = {},
  ): Promise<boolean> {
    const ids = new Set(known);
    const withTools = await this.prisma.message.findMany({
      where: {
        conversationId,
        seq: { gt: seq },
        role: 'assistant',
        parts: { array_contains: [{ type: 'dynamic-tool' }] },
      },
      select: { id: true, parts: true },
    });
    for (const { id, parts } of withTools) {
      const version = answerVersion(parts as unknown as AnswerPart[]);
      if (!ids.has(id) || versions[id] !== version) return true;
    }
    const rows = await this.prisma.message.findMany({
      where: { conversationId, seq: { gte: seq } },
      orderBy: { seq: 'asc' },
      select: { id: true, role: true, status: true, compareId: true },
    });
    const unseen = rows.flatMap((row, i) =>
      i > 0 && !ids.has(row.id) ? [i] : [],
    );
    const [at] = unseen;
    if (at === undefined) return false;
    const row = rows[at]!;
    const asked = rows[at - 1]!;
    const lostAnswer =
      row.role === 'assistant' &&
      row.status !== 'complete' &&
      row.compareId === null &&
      asked.role === 'user';
    // `asked` is known: it comes before the first unseen message.
    return unseen.length > 1 || !lostAnswer;
  }

  /**
   * Skips what is not the user's or already off. The locks keep an app or a
   * conversation that is being deleted from failing this on its foreign key.
   */
  private switchOff(userId: string, conversationId: string, ids: string[]) {
    return this.prisma.$executeRaw`
      INSERT INTO "ConversationPluginOff" ("conversationId", "pluginId")
      SELECT c.id, p.id
      FROM "Conversation" c JOIN "UserPlugin" p ON p."userId" = c."userId"
      WHERE c.id = ${conversationId}::uuid
        AND c."userId" = ${userId}::uuid
        AND p.id = ANY(${ids}::uuid[])
      FOR KEY SHARE
      ON CONFLICT DO NOTHING`;
  }

  /** Every user message is written here, every assistant one just below. */
  private insertUser(conversationId: string, msg: NewUserMessage) {
    return this.prisma.message.create({
      data: {
        id: msg.id,
        conversationId,
        role: 'user',
        parts: textParts(msg.text),
        searchText: normalizeSearch(msg.text),
        ...skillColumns(msg.skill),
        ...(msg.attachments?.length
          ? {
              attachments: {
                connect: msg.attachments.map((id) => ({
                  id,
                  conversationId: null,
                  rootId: null,
                })),
              },
            }
          : {}),
      },
    });
  }

  /** One answer of a pair. */
  private insertAssistant(
    conversationId: string,
    msg: StoredAssistant,
    compareId: string,
  ) {
    return this.prisma.message.create({
      data: {
        ...assistantColumns(msg),
        id: msg.id,
        conversationId,
        compareId,
        searchText: '',
      },
    });
  }

  private touch(conversationId: string) {
    return this.prisma.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: new Date() },
    });
  }
}
