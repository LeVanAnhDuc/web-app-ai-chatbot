import { Injectable } from '@nestjs/common';
import type { UIMessage } from 'ai';
import type { AssistantMetadata, ErrorCode } from '@ai-chatbot/shared';
import { PrismaService } from '../prisma/prisma.service.js';

const LOAD_LIMIT = 500;

export interface StoredAssistant {
  id: string;
  text: string;
  modelId: string;
  status: 'complete' | 'stopped' | 'error';
  errorCode?: ErrorCode;
}

export interface ConversationSummary {
  id: string;
  title: string;
  lastMessageAt: Date;
}

export type ChatUIMessage = UIMessage<AssistantMetadata>;

const textParts = (text: string) => [{ type: 'text', text }];

/**
 * Ownership rule: every public method that starts from a request takes `userId`
 * (`findOwned`, `load`, `createWithFirstMessage`), and every NEW public method
 * must too. The methods keyed by `conversationId` alone (`findMessage`,
 * `hasAssistantAfter`, `saveUserMessage`, `saveAssistant`,
 * `replaceLastAssistant`, `lastMessage`) are chat-internal: they trust that the
 * caller has already proven ownership with `findOwned`.
 */
@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Null for an unknown id and for another user's conversation alike. */
  async findOwned(
    userId: string,
    id: string,
  ): Promise<ConversationSummary | null> {
    return this.prisma.conversation.findFirst({
      where: { id, userId },
      select: { id: true, title: true, lastMessageAt: true },
    });
  }

  /** The 500 newest messages, returned oldest first. `seq` never leaves here. */
  async load(
    userId: string,
    id: string,
  ): Promise<{
    conversation: ConversationSummary;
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
      if (row.role === 'user') return { ...base, role: 'user' };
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
    msg: { id: string; text: string },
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
    msg: { id: string; text: string },
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.message.create({
        data: {
          id: msg.id,
          conversationId,
          role: 'user',
          parts: textParts(msg.text),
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
