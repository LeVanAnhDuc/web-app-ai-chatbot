import { Injectable } from '@nestjs/common';
import {
  codePointLength,
  DOCUMENTS_CHARS_MAX,
  DOCUMENTS_MAX,
  PROJECTS_MAX,
} from '@ai-chatbot/shared';
import type {
  ProjectDetail,
  ProjectDocumentInfo,
  ProjectPage,
  ProjectRef,
  ProjectSummary,
} from '@ai-chatbot/shared';
import { ModelSwitchesService } from '../ai/model-switches.service.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { normalizeSearch } from '../search/normalize.js';
import { decodeProjectCursor, encodeProjectCursor } from './project-cursor.js';

/**
 * The user filters change no count, but Prisma groups the whole table before it joins:
 * without them every list would read the rows of every user.
 */
const summaryOf = (userId: string) =>
  ({
    id: true,
    name: true,
    description: true,
    updatedAt: true,
    _count: {
      select: {
        conversations: { where: { userId } },
        documents: { where: { project: { userId } } },
      },
    },
  }) satisfies Prisma.ProjectSelect;

/** Never `content`: a stored text only leaves the server inside a prompt. */
const DOCUMENT = {
  id: true,
  name: true,
  charCount: true,
  createdAt: true,
} as const;

const detailOf = (userId: string) =>
  ({
    ...summaryOf(userId),
    instructions: true,
    useAccountInstructions: true,
    defaultModelId: true,
    documents: {
      select: DOCUMENT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    },
  }) satisfies Prisma.ProjectSelect;

interface SummaryRow {
  id: string;
  name: string;
  description: string;
  updatedAt: Date;
  _count: { conversations: number; documents: number };
}

function toSummary(row: SummaryRow): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    updatedAt: row.updatedAt.toISOString(),
    conversationCount: row._count.conversations,
    documentCount: row._count.documents,
  };
}

function toDocument(row: {
  id: string;
  name: string;
  charCount: number;
  createdAt: Date;
}): ProjectDocumentInfo {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export interface ProjectChanges {
  name?: string;
  description?: string;
  instructions?: string;
  useAccountInstructions?: boolean;
  defaultModelId?: string | null;
}

/** What one turn of a project's conversation adds to the system prompt. */
export interface ProjectPrompt {
  useAccountInstructions: boolean;
  instructions: string;
  documents: { name: string; content: string }[];
}

/**
 * Every method that starts from a request takes `userId`: another user's project looks
 * like an unknown one. `loadForPrompt` and `touch` are chat-internal and trust that the
 * caller owns the conversation the project id came from.
 */
@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly models: ModelSwitchesService,
  ) {}

  /** One page, newest update first; the counts come with the same queries. */
  async list(
    userId: string,
    opts: { cursor?: string; limit: number },
  ): Promise<ProjectPage> {
    const after = opts.cursor ? decodeProjectCursor(opts.cursor) : null;
    const rows = await this.prisma.project.findMany({
      where: {
        userId,
        ...(after
          ? {
              OR: [
                { updatedAt: { lt: after.updatedAt } },
                { updatedAt: after.updatedAt, id: { lt: after.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: opts.limit + 1,
      select: summaryOf(userId),
    });
    const page = rows.slice(0, opts.limit);
    const last = page.at(-1);
    return {
      items: page.map(toSummary),
      nextCursor:
        rows.length > opts.limit && last ? encodeProjectCursor(last) : null,
    };
  }

  findOwned(userId: string, id: string): Promise<ProjectRef | null> {
    return this.prisma.project.findFirst({
      where: { id, userId },
      select: { id: true, name: true },
    });
  }

  async read(userId: string, id: string): Promise<ProjectDetail | null> {
    const row = await this.prisma.project.findFirst({
      where: { id, userId },
      select: detailOf(userId),
    });
    return (
      row && {
        ...toSummary(row),
        instructions: row.instructions,
        useAccountInstructions: row.useAccountInstructions,
        defaultModelId: row.defaultModelId,
        documents: row.documents.map(toDocument),
        documentChars: row.documents.reduce((n, d) => n + d.charCount, 0),
      }
    );
  }

  async create(
    userId: string,
    { name, description }: { name: string; description?: string },
  ): Promise<ProjectDetail> {
    const id = await this.prisma.$transaction(async (tx) => {
      // Serialises this user's creates, so two at 49 cannot both pass the count.
      // NO KEY: inserts that reference the user (a new chat) are not blocked.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
      if ((await tx.project.count({ where: { userId } })) >= PROJECTS_MAX) {
        throw new ApiException(409, { code: 'LIMIT_REACHED' });
      }
      const row = await tx.project.create({
        data: { userId, name, description, nameSearch: normalizeSearch(name) },
        select: { id: true },
      });
      return row.id;
    });
    const project = await this.read(userId, id);
    if (!project) throw new ApiException(404, { code: 'NOT_FOUND' });
    return project;
  }

  /** Null when the project is not the user's. */
  async update(
    userId: string,
    id: string,
    changes: ProjectChanges,
  ): Promise<ProjectDetail | null> {
    const { name, defaultModelId } = changes;
    if (
      typeof defaultModelId === 'string' &&
      !(await this.models.resolve(defaultModelId))
    ) {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { defaultModelId: 'MODEL_UNAVAILABLE' },
      });
    }
    await this.prisma.project.updateMany({
      where: { id, userId },
      data: {
        ...changes,
        ...(name === undefined ? {} : { nameSearch: normalizeSearch(name) }),
      },
    });
    return this.read(userId, id);
  }

  /** Its documents and conversations go with it by cascade. False when not the user's. */
  async remove(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.project.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }

  /** Null when the project is not the user's. Both limits hold for parallel adds too. */
  async addDocument(
    userId: string,
    projectId: string,
    { name, content }: { name: string; content: string },
  ): Promise<ProjectDocumentInfo | null> {
    const charCount = codePointLength(content);
    return this.prisma.$transaction(async (tx) => {
      const owned = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM "Project"
        WHERE id = ${projectId}::uuid AND "userId" = ${userId}::uuid
        FOR NO KEY UPDATE`;
      if (owned.length === 0) return null;
      const { _count, _sum } = await tx.projectDocument.aggregate({
        where: { projectId },
        _count: true,
        _sum: { charCount: true },
      });
      if (_count >= DOCUMENTS_MAX) {
        throw new ApiException(409, { code: 'LIMIT_REACHED' });
      }
      if ((_sum.charCount ?? 0) + charCount > DOCUMENTS_CHARS_MAX) {
        throw new ApiException(400, {
          code: 'VALIDATION_FAILED',
          fields: { content: 'DOCUMENTS_TOO_LONG' },
        });
      }
      const row = await tx.projectDocument.create({
        data: { projectId, name, content, charCount },
        select: DOCUMENT,
      });
      return toDocument(row);
    });
  }

  /** False unless the document is in that project and the project is the user's. */
  async removeDocument(
    userId: string,
    projectId: string,
    id: string,
  ): Promise<boolean> {
    const { count } = await this.prisma.projectDocument.deleteMany({
      where: { id, projectId, project: { userId } },
    });
    return count > 0;
  }

  /** Null when the project was deleted meanwhile. */
  loadForPrompt(projectId: string): Promise<ProjectPrompt | null> {
    return this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        useAccountInstructions: true,
        instructions: true,
        documents: {
          select: { name: true, content: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
  }

  /** A message was sent in the project: it moves to the top of the list. */
  async touch(projectId: string): Promise<void> {
    // updateMany: a project deleted meanwhile is not an error.
    await this.prisma.project.updateMany({
      where: { id: projectId },
      data: { updatedAt: new Date() },
    });
  }
}
