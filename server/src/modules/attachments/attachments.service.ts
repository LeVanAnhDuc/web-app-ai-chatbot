import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { UIMessage } from 'ai';
import {
  ATTACHMENTS_BYTES_PER_USER,
  ATTACHMENTS_MAX,
} from '@ai-chatbot/shared';
import type {
  AttachmentInfo,
  FileFormat,
  StoredFilePage,
  UserMetadata,
} from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { cut } from '../../common/text/storable.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../conversations/cursor.js';
import { MEDIA_TYPES, readUpload, refused } from './read-upload.js';

const NAME_MAX = 200;
/** An upload that no message took by then is dropped. */
const UNSENT_MS = 24 * 60 * 60 * 1000;
/** Images of a conversation a model is given: the newest ones. */
const IMAGES_MAX = ATTACHMENTS_MAX;

/** Files of a conversation whose text is read again; there is no room for more. */
const FILES_MAX = 20;
export const FILE_LEFT_OUT = '[left out: no room]';

/** What a message shows of its files. */
export const ATTACHMENT_INFO = {
  select: {
    id: true,
    name: true,
    kind: true,
    mediaType: true,
    size: true,
    cut: true,
  } as const,
  orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
};

const FORMATS = new Map(
  Object.entries(MEDIA_TYPES).map(([format, type]) => [
    type,
    format as FileFormat,
  ]),
);

export const toInfo = (row: {
  id: string;
  name: string;
  kind: AttachmentInfo['kind'];
  mediaType: string | null;
  size: number;
  cut: boolean;
}): AttachmentInfo => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  size: row.size,
  ...(row.kind === 'file' && row.mediaType
    ? { format: FORMATS.get(row.mediaType) }
    : {}),
  ...(row.cut ? { cut: true } : {}),
});

export const filesOf = (message: UIMessage): AttachmentInfo[] =>
  message.role === 'user'
    ? ((message.metadata as UserMetadata | undefined)?.attachments ?? [])
    : [];

/** A file in the messages for a model, before it becomes text (`fileText`). */
export interface FilePart {
  type: 'data-file';
  data: { name: string; text: string };
}

/** The files of messages. Every method that starts from a request takes `userId`. */
@Injectable()
export class AttachmentsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `signal`: nobody waits for the answer any more. */
  async create(
    userId: string,
    name: string,
    bytes: Buffer,
    signal?: AbortSignal,
  ): Promise<AttachmentInfo> {
    const read = await readUpload(bytes, signal);
    const stored =
      (read.mediaType ? bytes.length : 0) +
      (read.kind === 'file' ? Buffer.byteLength(read.text) : 0);
    return this.prisma.$transaction(async (tx) => {
      // One at a time per account: uploads that run together count each other.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
      await tx.attachment.deleteMany({
        where: {
          userId,
          messageId: null,
          createdAt: { lt: new Date(Date.now() - UNSENT_MS) },
        },
      });
      const { _sum } = await tx.attachment.aggregate({
        where: { userId },
        _sum: { stored: true },
      });
      if ((_sum.stored ?? 0) + stored > ATTACHMENTS_BYTES_PER_USER) {
        throw refused('STORAGE_FULL');
      }
      const row = await tx.attachment.create({
        data: {
          id: randomUUID(),
          userId,
          // One line, and no more than a name.
          name: cut(name.replace(/\p{Cc}+/gu, ' ').trim(), NAME_MAX) || 'file',
          size: bytes.length,
          stored,
          ...read,
          ...(read.mediaType && { content: new Uint8Array(bytes) }),
        },
        select: ATTACHMENT_INFO.select,
      });
      return toInfo(row);
    });
  }

  /** The original of a file of the user, when it was kept. */
  async original(
    userId: string,
    id: string,
  ): Promise<{ mediaType: string; content: Uint8Array } | null> {
    const row = await this.prisma.attachment.findFirst({
      where: { id, userId },
      select: { mediaType: true, content: true },
    });
    return row?.mediaType && row.content
      ? { mediaType: row.mediaType, content: row.content }
      : null;
  }

  /** What the AI is given of a file of the user; null for an image. */
  async text(userId: string, id: string): Promise<string | null> {
    const row = await this.prisma.attachment.findFirst({
      where: { id, userId, kind: 'file' },
      select: { text: true },
    });
    return row && (row.text ?? '');
  }

  /** The sent files of the user, newest first. */
  async list(
    userId: string,
    { cursor, limit }: { cursor?: string; limit: number },
  ): Promise<StoredFilePage> {
    const after = cursor === undefined ? null : decodeCursor(cursor);
    const [rows, { _sum }] = await Promise.all([
      this.prisma.attachment.findMany({
        where: {
          userId,
          messageId: { not: null },
          ...(after && {
            OR: [
              { createdAt: { lt: after.lastMessageAt } },
              { createdAt: after.lastMessageAt, id: { lt: after.id } },
            ],
          }),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
          ...ATTACHMENT_INFO.select,
          createdAt: true,
          messageId: true,
          message: {
            select: { conversation: { select: { id: true, title: true } } },
          },
        },
      }),
      this.prisma.attachment.aggregate({
        where: { userId },
        _sum: { stored: true },
      }),
    ]);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => ({
        ...toInfo(row),
        createdAt: row.createdAt.toISOString(),
        messageId: row.messageId!,
        conversation: row.message!.conversation,
      })),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ lastMessageAt: last.createdAt, id: last.id })
          : null,
      used: _sum.stored ?? 0,
    };
  }

  /** Deletes a sent file for good: its message stays, without it. */
  async removeSent(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.attachment.deleteMany({
      where: { id, userId, messageId: { not: null } },
    });
    return count > 0;
  }

  /** Drops an upload that was not sent; one in a message goes with the message. */
  async removeUnsent(userId: string, id: string): Promise<void> {
    await this.prisma.attachment.deleteMany({
      where: { id, userId, messageId: null },
    });
  }

  /**
   * 400 unless each file is the user's and free, or already in one of `messages` of the
   * conversation (a retry, or the message that is being edited). Tells whether one is
   * an image.
   */
  async assertUsable(
    userId: string,
    ids: string[],
    conversationId: string,
    messages: string[],
  ): Promise<boolean> {
    if (ids.length === 0) return false;
    const rows = await this.prisma.attachment.findMany({
      where: {
        id: { in: ids },
        userId,
        OR: [
          { messageId: null },
          { conversationId, messageId: { in: messages } },
        ],
      },
      select: { kind: true },
    });
    if (rows.length !== ids.length) {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { attachments: 'FILE_GONE' },
      });
    }
    return rows.some((row) => row.kind === 'image');
  }

  /** Whether the newest question of the user's conversation has an image. */
  async lastHasImage(userId: string, conversationId: string): Promise<boolean> {
    const last = await this.prisma.message.findFirst({
      where: { conversationId, role: 'user', conversation: { userId } },
      orderBy: { seq: 'desc' },
      select: {
        attachments: { where: { kind: 'image' }, select: { id: true } },
      },
    });
    return (last?.attachments.length ?? 0) > 0;
  }

  /** The messages with the text of their files, in front of what the user wrote. */
  async withTexts(messages: UIMessage[]): Promise<UIMessage[]> {
    const ids = messages
      .flatMap(filesOf)
      .filter((file) => file.kind === 'file')
      .map((file) => file.id)
      .slice(-FILES_MAX);
    if (ids.length === 0) return messages;
    const rows = await this.prisma.attachment.findMany({
      where: { id: { in: ids } },
      select: { id: true, text: true, cut: true },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return messages.map((message) => {
      const files = filesOf(message)
        .filter((file) => file.kind === 'file')
        .map(({ id, name }): FilePart => {
          const row = byId.get(id);
          const text = row?.cut
            ? `${row.text}\n[cut: the file is longer]`
            : (row?.text ?? FILE_LEFT_OUT);
          return { type: 'data-file', data: { name, text } };
        });
      return files.length > 0
        ? { ...message, parts: [...files, ...message.parts] }
        : message;
    });
  }

  /**
   * The messages with their newest images, for a model that `sees` them. A note takes
   * the place of any other image, so the model knows that there was one.
   */
  async withImages(messages: UIMessage[], sees: boolean): Promise<UIMessage[]> {
    const images = messages
      .flatMap(filesOf)
      .filter((file) => file.kind === 'image');
    if (images.length === 0) return messages;
    const rows = sees
      ? await this.prisma.attachment.findMany({
          where: { id: { in: images.slice(-IMAGES_MAX).map(({ id }) => id) } },
          select: { id: true, mediaType: true, content: true },
        })
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const why = sees ? 'no longer shown' : 'you cannot see images';
    return messages.map((message) => {
      const shown = filesOf(message)
        .filter((file) => file.kind === 'image')
        .map(({ id, name }): UIMessage['parts'][number] => {
          const row = byId.get(id);
          return row?.content && row.mediaType
            ? {
                type: 'file',
                mediaType: row.mediaType,
                url: `data:${row.mediaType};base64,${Buffer.from(row.content).toString('base64')}`,
              }
            : {
                type: 'text',
                text: `[image ${JSON.stringify(name)}: ${why}]`,
              };
        });
      return shown.length > 0
        ? { ...message, parts: [...shown, ...message.parts] }
        : message;
    });
  }
}
