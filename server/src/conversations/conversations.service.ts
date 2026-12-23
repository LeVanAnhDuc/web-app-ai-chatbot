import { Injectable } from '@nestjs/common';
import type { UIMessage } from 'ai';
import {
  AROUND_BEFORE,
  CONVERSATION_LOAD_LIMIT,
  MESSAGES_PAGE,
} from '@ai-chatbot/shared';
import type {
  AssistantMetadata,
  ConversationPage,
  ConversationSummary as SharedConversationSummary,
  ErrorCode,
  ProjectRef,
  UserMetadata,
} from '@ai-chatbot/shared';
import { ApiException } from '../common/api-exception.js';
import type { Message } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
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
  modelId: string;
  status: 'complete' | 'stopped' | 'error';
  errorCode?: ErrorCode;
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
}

export type ChatUIMessage = UIMessage<AssistantMetadata | UserMetadata>;

/** Messages oldest first; `olderCursor` is null when none are older. */
export interface MessagePage {
  messages: ChatUIMessage[];
  olderCursor: string | null;
}

export interface LoadedPage extends MessagePage {
  conversation: ConversationSummaryRow;
}

/** The wire shape of a stored message. `seq` never leaves here. */
function toUIMessage(row: Message): ChatUIMessage {
  const base = {
    id: row.id,
    parts: row.parts as unknown as ChatUIMessage['parts'],
  };
  if (row.role === 'user') {
    return {
      ...base,
      role: 'user',
      ...(row.skillName ? { metadata: { skillName: row.skillName } } : {}),
    };
  }
  return {
    ...base,
    role: 'assistant',
    metadata: {
      modelId: row.modelId ?? '',
      status: row.status,
      ...(row.errorCode ? { errorCode: row.errorCode as ErrorCode } : {}),
    },
  };
}

/** `rows` oldest first; `hasOlder` when messages older than them exist. */
function toPage(
  conversationId: string,
  rows: Message[],
  hasOlder: boolean,
): MessagePage {
  const oldest = rows[0];
  return {
    messages: rows.map(toUIMessage),
    olderCursor:
      hasOlder && oldest
        ? encodeMessageCursor({ conversationId, seq: oldest.seq })
        : null,
  };
}

const textParts = (text: string) => [{ type: 'text', text }];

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
 * `createWithFirstMessage`),
 * and every NEW public method must too. The methods keyed by `conversationId` alone (`findMessage`,
 * `loadContext`, `hasAssistantAfter`, `saveUserMessage`, `saveAssistant`,
 * `replaceLastAssistant`, `replaceFromMessage`, `lastMessage`, `lastUserSkill`,
 * `hasUnseenAfter`, `projectOf`) are internal: they trust that the
 * caller has already proven ownership with `findOwned`.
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
      take: room + 1,
    });
    const shown = [...before.slice(0, room).reverse(), ...rows];
    return {
      conversation,
      ...toPage(id, shown, before.length > room),
      aroundFound: true,
    };
  }

  /** What the AI may read, oldest first: never tied to the page on screen. */
  async loadContext(conversationId: string): Promise<ChatUIMessage[]> {
    const { messages } = await this.pageBefore(
      conversationId,
      undefined,
      CONVERSATION_LOAD_LIMIT,
    );
    return messages;
  }

  /** The `limit` newest messages older than `before`; one more tells whether any are left. */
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
      take: limit + 1,
    });
    return toPage(
      conversationId,
      rows.slice(0, limit).reverse(),
      rows.length > limit,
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

  /** A new conversation and its first message, all or nothing: no empty shell on failure. */
  async createWithFirstMessage(
    userId: string,
    id: string,
    title: string,
    msg: NewUserMessage,
    projectId?: string,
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

  async saveUserMessage(
    conversationId: string,
    msg: NewUserMessage,
  ): Promise<void> {
    await this.prisma.$transaction([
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
      this.prisma.message.deleteMany({
        where: { conversationId, seq: { gte: target.seq } },
      }),
      this.insertUser(conversationId, { ...msg, skill }),
      this.touch(conversationId),
    ]);
    return 'replaced';
  }

  async saveAssistant(
    conversationId: string,
    msg: StoredAssistant,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.insertAssistant(conversationId, msg),
      this.touch(conversationId),
    ]);
  }

  /** Regenerate: the old assistant row is swapped for the new one atomically. */
  async replaceLastAssistant(
    conversationId: string,
    oldId: string,
    msg: StoredAssistant,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.message.deleteMany({
        where: { id: oldId, conversationId, role: 'assistant' },
      }),
      this.insertAssistant(conversationId, msg),
      this.touch(conversationId),
    ]);
  }

  async lastMessage(conversationId: string): Promise<{
    id: string;
    role: 'user' | 'assistant';
    status: string;
  } | null> {
    return this.prisma.message.findFirst({
      where: { conversationId },
      orderBy: { seq: 'desc' },
      select: { id: true, role: true, status: true },
    });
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
   */
  async hasUnseenAfter(
    conversationId: string,
    seq: bigint,
    known: string[],
  ): Promise<boolean> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId, seq: { gte: seq } },
      orderBy: { seq: 'asc' },
      select: { id: true, role: true, status: true },
    });
    const ids = new Set(known);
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
      asked.role === 'user';
    // `asked` is known: it comes before the first unseen message.
    return unseen.length > 1 || !lostAnswer;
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
      },
    });
  }

  private insertAssistant(conversationId: string, msg: StoredAssistant) {
    return this.prisma.message.create({
      data: {
        id: msg.id,
        conversationId,
        role: 'assistant',
        parts: textParts(msg.text),
        searchText: normalizeSearch(msg.text),
        modelId: msg.modelId,
        status: msg.status,
        errorCode: msg.errorCode ?? null,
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
