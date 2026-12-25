import { Injectable } from '@nestjs/common';
import { SKILLS_MAX } from '@ai-chatbot/shared';
import type { Skill } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';

const SELECT = {
  id: true,
  name: true,
  description: true,
  instructions: true,
} as const;

/** The unique (userId, name) index is the only race-free arbiter of a name. */
function asNameTaken(err: unknown): unknown {
  return (err as { code?: unknown } | null)?.code === 'P2002'
    ? new ApiException(409, {
        code: 'VALIDATION_FAILED',
        fields: { name: 'NAME_TAKEN' },
      })
    : err;
}

/** Every method takes `userId`: another user's skill looks like an unknown one. */
@Injectable()
export class SkillsService {
  constructor(private readonly prisma: PrismaService) {}

  /** All of them, by name: SKILLS_MAX bounds the list, so it is not paged. */
  list(userId: string): Promise<Skill[]> {
    return this.prisma.skill.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      select: SELECT,
    });
  }

  findOwned(userId: string, id: string): Promise<Skill | null> {
    return this.prisma.skill.findFirst({
      where: { id, userId },
      select: SELECT,
    });
  }

  async create(userId: string, data: Omit<Skill, 'id'>): Promise<Skill> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Serialises this user's creates, so two at 49 cannot both pass the count.
        // NO KEY: inserts that reference the user (a new chat) are not blocked.
        await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
        if ((await tx.skill.count({ where: { userId } })) >= SKILLS_MAX) {
          throw new ApiException(409, { code: 'LIMIT_REACHED' });
        }
        return tx.skill.create({ data: { ...data, userId }, select: SELECT });
      });
    } catch (err) {
      throw asNameTaken(err);
    }
  }

  /** Null when the skill is not the user's. */
  async update(
    userId: string,
    id: string,
    data: Partial<Omit<Skill, 'id'>>,
  ): Promise<Skill | null> {
    try {
      const { count } = await this.prisma.skill.updateMany({
        where: { id, userId },
        data,
      });
      return count === 0 ? null : await this.findOwned(userId, id);
    } catch (err) {
      throw asNameTaken(err);
    }
  }

  /** False when the skill is not the user's. */
  async remove(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.skill.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }
}
