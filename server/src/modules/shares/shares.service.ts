import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { codeMark, SHARE_MESSAGES_MAX } from '@ai-chatbot/shared';
import type {
  ShareInfo,
  SharedContent,
  ShareRequest,
} from '@ai-chatbot/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../ai/model-catalog.service.js';
import { ATTACHMENT_INFO, toInfo } from '../attachments/attachments.service.js';
import { PageEditsService } from '../conversations/page-edits.service.js';
import { chatCopy, pageCopy } from './shared-copy.js';
import type { SourceMessage, StoredShare } from './shared-copy.js';

const INFO = {
  id: true,
  token: true,
  conversationId: true,
  pageKey: true,
  pageMark: true,
  title: true,
  files: true,
  sharedAt: true,
} as const;

const toShareInfo = (
  row: Prisma.ShareGetPayload<{ select: typeof INFO }>,
): ShareInfo => ({
  ...row,
  pageKey: row.pageKey === '' ? null : row.pageKey,
  pageMark: row.pageMark === '' ? null : row.pageMark,
  sharedAt: row.sharedAt.toISOString(),
});

/** 256 bits, in 43 characters that need no escaping in an address. */
const newToken = () => randomBytes(32).toString('base64url');
const TOKEN = /^[\w-]{43}$/;

@Injectable()
export class SharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pageEdits: PageEditsService,
    private readonly models: ModelCatalog,
  ) {}

  /**
   * Copies the chat, or one page of it, as it is now. A link that is on keeps its address
   * and shows the new copy. Null when the user has no such conversation or page, or the
   * link to `renew` is off.
   */
  async share(
    userId: string,
    conversationId: string,
    { files, page, renew }: ShareRequest,
  ): Promise<ShareInfo | null> {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { title: true },
    });
    if (!conversation) return null;
    const [rows, edits] = await Promise.all([
      this.prisma.message.findMany({
        where: {
          conversationId,
          // A page can also be opened from an answer that was not picked.
          ...(page ? {} : { OR: [{ compareId: null }, { picked: true }] }),
        },
        orderBy: { seq: 'desc' },
        ...(page ? {} : { take: SHARE_MESSAGES_MAX + 1 }),
        select: {
          id: true,
          role: true,
          parts: true,
          modelId: true,
          status: true,
          attachments: ATTACHMENT_INFO,
        },
      }),
      this.pageEdits.list(conversationId),
    ]);
    const cut = !page && rows.length > SHARE_MESSAGES_MAX;
    const source = (cut ? rows.slice(0, SHARE_MESSAGES_MAX) : rows)
      .reverse()
      .map(({ attachments, parts, ...row }) => ({
        ...row,
        parts: parts as unknown as SourceMessage['parts'],
        files: attachments.map(toInfo),
      }));

    let title = conversation.title;
    let content: StoredShare;
    if (page) {
      const copy = pageCopy(source, edits, page);
      if (!copy) return null;
      ({ title, content } = copy);
    } else {
      if (source.length === 0) return null;
      content = chatCopy(source, edits, this.models.available(), {
        files,
        cut,
      });
    }
    const pageKey = page?.key ?? '';
    const shown = {
      title,
      pageMark: page ? codeMark(page.code) : '',
      files: page ? false : files,
      content: content as unknown as Prisma.InputJsonValue,
      sharedAt: new Date(),
    };
    if (renew !== undefined) {
      const [row] = await this.prisma.share.updateManyAndReturn({
        where: { id: renew, userId, conversationId, pageKey },
        data: shown,
        select: INFO,
      });
      return row ? toShareInfo(row) : null;
    }
    const row = await this.prisma.share.upsert({
      where: { conversationId_pageKey: { conversationId, pageKey } },
      create: {
        ...shown,
        token: newToken(),
        userId,
        conversationId,
        pageKey,
      },
      update: shown,
      select: INFO,
    });
    return toShareInfo(row);
  }

  /** The links of the account that are on, or those of one conversation, newest first. */
  async list(userId: string, conversationId?: string): Promise<ShareInfo[]> {
    const rows = await this.prisma.share.findMany({
      where: { userId, conversationId },
      orderBy: [{ sharedAt: 'desc' }, { id: 'desc' }],
      select: INFO,
    });
    return rows.map(toShareInfo);
  }

  /** The address stops working at once and never comes back. */
  async turnOff(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.share.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }

  /** For anyone who has the address. */
  async open(token: string): Promise<SharedContent | null> {
    if (!TOKEN.test(token)) return null;
    const row = await this.prisma.share.findUnique({
      where: { token },
      select: { title: true, sharedAt: true, content: true },
    });
    return (
      row && {
        ...(row.content as unknown as StoredShare),
        title: row.title,
        sharedAt: row.sharedAt.toISOString(),
      }
    );
  }

  /** A file of a shared chat, when the link was made with files and it still exists. */
  async file(
    token: string,
    fileId: string,
  ): Promise<{ mediaType: string; content: Uint8Array } | null> {
    if (!TOKEN.test(token)) return null;
    const share = await this.prisma.share.findUnique({
      where: { token },
      select: { userId: true, conversationId: true, content: true },
    });
    const content = share?.content as unknown as StoredShare | undefined;
    const listed =
      content?.kind === 'chat' &&
      content.messages.some(
        (m) => m.role === 'user' && m.files.some((f) => f.id === fileId),
      );
    if (!share || !listed) return null;
    const file = await this.prisma.attachment.findFirst({
      where: {
        id: fileId,
        userId: share.userId,
        conversationId: share.conversationId,
      },
      select: { mediaType: true, content: true, text: true },
    });
    if (!file) return null;
    // Of a plain text file only the text was kept.
    return file.mediaType && file.content
      ? { mediaType: file.mediaType, content: file.content }
      : {
          mediaType: 'text/plain; charset=utf-8',
          content: Buffer.from(file.text ?? ''),
        };
  }
}
