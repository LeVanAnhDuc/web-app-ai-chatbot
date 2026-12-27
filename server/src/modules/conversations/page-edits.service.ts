import { Injectable } from '@nestjs/common';
import { PAGE_EDITS_MAX } from '@ai-chatbot/shared';
import type { NewPageEdit, PageEdit } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';

const SELECT = {
  id: true,
  messageId: true,
  after: true,
  key: true,
  code: true,
} as const;

/** Versions of pages that the user wrote. */
@Injectable()
export class PageEditsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Oldest first. The caller has checked whose conversation it is. */
  list(conversationId: string): Promise<PageEdit[]> {
    return this.prisma.pageEdit.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: SELECT,
    });
  }

  /** Null when the conversation is not the user's. */
  async listOwned(
    userId: string,
    conversationId: string,
  ): Promise<PageEdit[] | null> {
    const owned = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    return owned && this.list(conversationId);
  }

  /** Null when the user has no such answer. */
  create(
    userId: string,
    conversationId: string,
    { messageId, after, key, code }: NewPageEdit,
  ): Promise<PageEdit | null> {
    return this.prisma.$transaction(async (tx) => {
      // Locks the conversation, so two at the limit cannot both pass the count.
      const [owned] = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM "Conversation"
        WHERE id = ${conversationId}::uuid AND "userId" = ${userId}::uuid
        FOR NO KEY UPDATE`;
      const answer =
        owned &&
        (await tx.message.findFirst({
          where: { conversationId, id: messageId, role: 'assistant' },
          select: { id: true },
        }));
      if (!answer) return null;
      if (
        (await tx.pageEdit.count({ where: { conversationId } })) >=
        PAGE_EDITS_MAX
      ) {
        throw new ApiException(409, { code: 'LIMIT_REACHED' });
      }
      return tx.pageEdit.create({
        data: { conversationId, messageId, after, key, code },
        select: SELECT,
      });
    });
  }
}
