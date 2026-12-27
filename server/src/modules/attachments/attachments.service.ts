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
  FileVersion,
  FileVersions,
  StoredFilePage,
  UserMetadata,
} from '@ai-chatbot/shared';
import type { OfficeFormat } from '@ai-chatbot/shared/office';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import { cut, storable } from '../../common/text/storable.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../conversations/cursor.js';
import type { WrittenFile } from './file-jobs.js';
import {
  MEDIA_TYPES,
  readUpload,
  refused,
  textColumns,
} from './read-upload.js';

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

/** Uploaded, but in no message yet. Not a later version, which belongs to its file. */
const UNSENT = { conversationId: null, rootId: null };
/** Files in a conversation: sent ones and those the AI made there. */
const IN_CHAT = { conversationId: { not: null }, rootId: null };
const NEWEST = { orderBy: { version: 'desc' as const }, take: 1 };

/** A Word or Excel file of a conversation, as it is now. */
export interface OfficeFile {
  id: string;
  name: string;
  format: OfficeFormat;
  newest: { id: string; version: number };
}

/** Two names that look alike are: a Mac writes accents as signs of their own. */
export const sameName = (name: string) =>
  name.normalize('NFC').trim().toLowerCase();

const newName = (name: string) =>
  // One line, and no more than a name.
  cut(name.replace(/\p{Cc}+/gu, ' ').trim(), NAME_MAX) || 'file';

/** A file in the messages for a model, before it becomes text (`fileText`). */
export interface FilePart {
  type: 'data-file';
  data: {
    name: string;
    text: string;
    /** The AI made it in this chat. */
    made?: true;
    /** Who made the newest version, when there is more than one. */
    changed?: { by: 'user' | 'ai'; version: number };
  };
}

const VERSION = {
  id: true,
  version: true,
  author: true,
  size: true,
  cut: true,
  createdAt: true,
} as const;

const toVersion = (row: {
  id: string;
  version: number;
  author: 'user' | 'ai';
  size: number;
  cut: boolean;
  createdAt: Date;
}): FileVersion => ({
  id: row.id,
  version: row.version,
  author: row.author,
  size: row.size,
  ...(row.cut && { cut: true }),
  createdAt: row.createdAt.toISOString(),
});

const fileColumns = (
  bytes: Uint8Array,
  { text, cut: isCut }: { text: string; cut: boolean },
) => ({
  kind: 'file' as const,
  size: bytes.length,
  content: new Uint8Array(bytes),
  ...textColumns(storable(text).trim(), isCut),
});

type OwnColumns = 'id' | 'userId' | 'stored';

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
    const row = await this.store(userId, () => ({
      name: newName(name),
      size: bytes.length,
      ...read,
      ...(read.mediaType && { content: new Uint8Array(bytes) }),
    }));
    return toInfo(row);
  }

  /** Stores a file unless the account has no room. `columns` runs once nobody else can write. */
  private async store(
    userId: string,
    columns: (
      tx: Prisma.TransactionClient,
    ) =>
      | Promise<Omit<Prisma.AttachmentUncheckedCreateInput, OwnColumns>>
      | Omit<Prisma.AttachmentUncheckedCreateInput, OwnColumns>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // One at a time per account: uploads that run together count each other.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
      await tx.attachment.deleteMany({
        where: {
          userId,
          ...UNSENT,
          createdAt: { lt: new Date(Date.now() - UNSENT_MS) },
        },
      });
      const data = await columns(tx);
      const stored =
        (data.content?.byteLength ?? 0) + Buffer.byteLength(data.text ?? '');
      const { _sum } = await tx.attachment.aggregate({
        where: { userId },
        _sum: { stored: true },
      });
      if ((_sum.stored ?? 0) + stored > ATTACHMENTS_BYTES_PER_USER) {
        throw refused('STORAGE_FULL');
      }
      return tx.attachment.create({
        data: { ...data, id: randomUUID(), userId, stored },
        select: { ...ATTACHMENT_INFO.select, ...VERSION },
      });
    });
  }

  /** The versions of a file of the user, by the id of any of them. */
  async versions(userId: string, id: string): Promise<FileVersions | null> {
    const row = await this.prisma.attachment.findFirst({
      where: { id, userId },
      select: { id: true, rootId: true, name: true, mediaType: true },
    });
    const format = FORMATS.get(row?.mediaType ?? '');
    if (!row || !format) return null;
    const root = row.rootId ?? row.id;
    const rows = await this.prisma.attachment.findMany({
      where: { userId, OR: [{ id: root }, { rootId: root }] },
      orderBy: { version: 'asc' },
      select: VERSION,
    });
    return { name: row.name, format, items: rows.map(toVersion) };
  }

  /** What the user made of the version `baseId` in the app, as the next one. */
  async saveEdited(
    userId: string,
    baseId: string,
    bytes: Buffer,
    signal?: AbortSignal,
  ): Promise<FileVersion> {
    const base = await this.prisma.attachment.findFirst({
      where: { id: baseId, userId },
      select: { mediaType: true },
    });
    const format = FORMATS.get(base?.mediaType ?? '');
    if (format !== 'docx' && format !== 'xlsx') throw notFound();
    const read = await readUpload(bytes, signal);
    if (read.kind !== 'file' || read.mediaType !== MEDIA_TYPES[format]) {
      throw refused('OFFICE_UNREADABLE');
    }
    return this.addVersion(userId, baseId, 'user', bytes, read);
  }

  /** 409 when `baseId` is not the newest version any more: nobody's work gets lost. */
  async addVersion(
    userId: string,
    baseId: string,
    author: 'user' | 'ai',
    bytes: Uint8Array,
    read: { text: string; cut: boolean },
  ): Promise<FileVersion> {
    const row = await this.store(userId, async (tx) => {
      const base = await tx.attachment.findFirst({
        where: { id: baseId, userId },
        select: { id: true, rootId: true },
      });
      const root =
        base &&
        (await tx.attachment.findFirst({
          where: { id: base.rootId ?? base.id, ...IN_CHAT },
          select: {
            id: true,
            name: true,
            mediaType: true,
            version: true,
            versions: { ...NEWEST, select: { id: true, version: true } },
          },
        }));
      if (!root) throw notFound();
      const newest = root.versions[0] ?? root;
      if (newest.id !== baseId) {
        throw new ApiException(409, { code: 'FILE_CHANGED' });
      }
      return {
        rootId: root.id,
        version: newest.version + 1,
        author,
        name: root.name,
        mediaType: root.mediaType,
        ...fileColumns(bytes, read),
      };
    });
    return toVersion(row);
  }

  /** A file the AI made in a conversation; the caller has proven whose that is. */
  async addMade(
    userId: string,
    conversationId: string,
    name: string,
    format: OfficeFormat,
    file: WrittenFile,
  ): Promise<AttachmentInfo> {
    const stem = newName(name.replace(/\.(docx?|xlsx?)$/i, '')).slice(
      0,
      NAME_MAX - 12,
    );
    const row = await this.store(userId, async (tx) => {
      const others = await tx.attachment.findMany({
        where: { userId, conversationId, rootId: null },
        select: { name: true },
      });
      const taken = new Set(others.map((other) => sameName(other.name)));
      // The AI finds a file by its name: a second one would hide the first.
      let own = `${stem}.${format}`;
      for (let n = 2; taken.has(sameName(own)); n++) {
        own = `${stem} (${n}).${format}`;
      }
      return {
        conversationId,
        author: 'ai',
        name: own,
        mediaType: MEDIA_TYPES[format],
        ...fileColumns(file.bytes, file),
      };
    });
    return toInfo(row);
  }

  /**
   * The Word and Excel files of a conversation of the user, newest first, and those of
   * `ids` that are about to be sent.
   */
  async officeFiles(
    userId: string,
    conversationId: string,
    ids: string[] = [],
  ): Promise<OfficeFile[]> {
    const rows = await this.prisma.attachment.findMany({
      where: {
        userId,
        rootId: null,
        mediaType: { in: [MEDIA_TYPES.docx, MEDIA_TYPES.xlsx] },
        OR: [{ conversationId }, { id: { in: ids }, ...UNSENT }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        name: true,
        mediaType: true,
        version: true,
        versions: { ...NEWEST, select: { id: true, version: true } },
      },
    });
    return rows.map(({ id, name, mediaType, version, versions }) => ({
      id,
      name,
      format: FORMATS.get(mediaType!) as OfficeFormat,
      newest: versions[0] ?? { id, version },
    }));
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

  /** The files in the conversations of the user, newest first. */
  async list(
    userId: string,
    { cursor, limit }: { cursor?: string; limit: number },
  ): Promise<StoredFilePage> {
    const after = cursor === undefined ? null : decodeCursor(cursor);
    const [rows, { _sum }] = await Promise.all([
      this.prisma.attachment.findMany({
        where: {
          userId,
          ...IN_CHAT,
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
          conversation: { select: { id: true, title: true } },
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
        messageId: row.messageId,
        conversation: row.conversation!,
      })),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ lastMessageAt: last.createdAt, id: last.id })
          : null,
      used: _sum.stored ?? 0,
    };
  }

  /** Deletes a file for good, with its versions: its message stays, without it. */
  async removeSent(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.attachment.deleteMany({
      where: { id, userId, ...IN_CHAT },
    });
    return count > 0;
  }

  /** Drops an upload that was not sent; one in a message goes with the message. */
  async removeUnsent(userId: string, id: string): Promise<void> {
    await this.prisma.attachment.deleteMany({
      where: { id, userId, ...UNSENT },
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
        OR: [UNSENT, { conversationId, messageId: { in: messages } }],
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

  /**
   * The messages with the text of their files as they are now, in front of what the user
   * wrote. Files the AI made in the conversation stand in the last question.
   */
  async withTexts(
    messages: UIMessage[],
    conversationId: string,
  ): Promise<UIMessage[]> {
    const made = await this.prisma.attachment.findMany({
      where: { conversationId, messageId: null, rootId: null },
      orderBy: { createdAt: 'desc' },
      take: FILES_MAX,
      select: { id: true, name: true },
    });
    const ids = messages
      .flatMap(filesOf)
      .filter((file) => file.kind === 'file')
      .map((file) => file.id)
      .concat(made.map((file) => file.id).reverse())
      .slice(-FILES_MAX);
    if (ids.length === 0) return messages;
    const select = { text: true, cut: true, version: true, author: true };
    const rows = await this.prisma.attachment.findMany({
      where: { id: { in: ids } },
      select: { id: true, ...select, versions: { ...NEWEST, select } },
    });
    const byId = new Map(
      rows.map(({ id, versions, ...first }) => [id, versions[0] ?? first]),
    );
    const partOf = ({ id, name }: { id: string; name: string }): FilePart => {
      const row = byId.get(id);
      const text = row?.cut
        ? `${row.text}\n[cut: the file is longer]`
        : (row?.text ?? FILE_LEFT_OUT);
      const changed = row &&
        row.version > 1 && { by: row.author, version: row.version };
      return {
        type: 'data-file',
        data: { name, text, ...(changed && { changed }) },
      };
    };
    const question = messages.findLast((m) => m.role === 'user');
    return messages.map((message) => {
      const files = filesOf(message)
        .filter((file) => file.kind === 'file')
        .map(partOf);
      if (message === question) {
        for (const file of made) {
          const part = partOf(file);
          files.unshift({ ...part, data: { ...part.data, made: true } });
        }
      }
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
