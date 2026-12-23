import { Injectable } from '@nestjs/common';
import type { UIMessage } from 'ai';
import type {
  AssistantMetadata,
  ConversationPage,
  ConversationSummary as SharedConversationSummary,
  ErrorCode,
  UserMetadata,
} from '@ai-chatbot/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { decodeCursor, encodeCursor } from './cursor.js';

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

const LOAD_LIMIT = 500;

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

const textParts = (text: string) => [{ type: 'text', text }];

const skillColumns = (skill: SkillCopy | undefined) => ({
  skillName: skill?.name ?? null,
  skillInstructions: skill?.instructions ?? null,
});

/**
 * Ownership rule: every public method that starts from a request takes `userId`
 * (`findOwned`, `list`, `rename`, `remove`, `load`, `createWithFirstMessage`),
 * and every NEW public method must too. The methods keyed by `conversationId` alone (`findMessage`,
 * `hasAssistantAfter`, `saveUserMessage`, `saveAssistant`,
 * `replaceLastAssistant`, `lastMessage`, `lastUserSkill`) are chat-internal: they trust that the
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

  /**
   * One page of the user's conversations, newest first. Keyset pagination on
   * `(lastMessageAt, id)`: a conversation created mid-paging cannot shift or
   * repeat rows. Fetches limit+1 to know whether another page exists.
   */
  async list(
    userId: string,
    opts: { cursor?: string; limit: number },
  ): Promise<ConversationPage> {
    const after = opts.cursor ? decodeCursor(opts.cursor) : null;
    const rows = await this.prisma.conversation.findMany({
      where: {
        userId,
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
      data: { title },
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

  /** The 500 newest messages, returned oldest first. `seq` never leaves here. */
  async load(
    userId: string,
    id: string,
  ): Promise<{
    conversation: ConversationSummaryRow;
    messages: ChatUIMessage[];
  } | null> {
    const conversation = await this.findOwned(userId, id);
    if (!conversation) return null;
    const rows = await this.prisma.message.findMany({
      where: { conversationId: id },
      orderBy: { seq: 'desc' },
      take: LOAD_LIMIT,
    });
    rows.reverse();
    const messages = rows.map((row): ChatUIMessage => {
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
    });
    return { conversation, messages };
  }

  /** Message ids are only unique inside their conversation. */
  async findMessage(
    conversationId: string,
    id: string,
  ): Promise<{ conversationId: string; seq: bigint } | null> {
    return this.prisma.message.findUnique({
      where: { conversationId_id: { conversationId, id } },
      select: { conversationId: true, seq: true },
    });
  }

  /** A new conversation and its first message, all or nothing: no empty shell on failure. */
  async createWithFirstMessage(
    userId: string,
    id: string,
    title: string,
    msg: NewUserMessage,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.conversation.create({
        data: { id, userId, title, lastMessageAt: new Date() },
      }),
      this.prisma.message.create({
        data: {
          id: msg.id,
          conversationId: id,
          role: 'user',
          parts: textParts(msg.text),
          ...skillColumns(msg.skill),
        },
      }),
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
      this.prisma.message.create({
        data: {
          id: msg.id,
          conversationId,
          role: 'user',
          parts: textParts(msg.text),
          ...skillColumns(msg.skill),
        },
      }),
      this.touch(conversationId),
    ]);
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
    return row?.skillName && row.skillInstructions
      ? { name: row.skillName, instructions: row.skillInstructions }
      : undefined;
  }

  private insertAssistant(conversationId: string, msg: StoredAssistant) {
    return this.prisma.message.create({
      data: {
        id: msg.id,
        conversationId,
        role: 'assistant',
        parts: textParts(msg.text),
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
