import { Injectable } from '@nestjs/common';
import type { PublicUser } from '@ai-chatbot/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { PasswordHasher } from './password-hasher.js';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
  ) {}

  /** `email` must already be normalized (normalizeEmail). FR-01. */
  async create(email: string, password: string): Promise<PublicUser> {
    const passwordHash = await this.hasher.hash(password);
    try {
      const row = await this.prisma.user.create({
        data: { email, passwordHash },
      });
      return { id: row.id, email: row.email };
    } catch (error) {
      // No pre-check query: the unique index is the only race-free arbiter.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ApiException(409, { code: 'AUTH_EMAIL_TAKEN' });
      }
      throw error;
    }
  }

  /** FR-02. Unknown email and wrong password both yield null. */
  async verifyCredentials(
    email: string,
    password: string,
  ): Promise<PublicUser | null> {
    const row = await this.prisma.user.findUnique({ where: { email } });
    if (!row) {
      await this.hasher.verifyAgainstDummy(password);
      return null;
    }
    if (!(await this.hasher.verify(row.passwordHash, password))) return null;
    return { id: row.id, email: row.email };
  }

  async findById(id: string): Promise<PublicUser | null> {
    const row = await this.prisma.user.findUnique({ where: { id } });
    return row ? { id: row.id, email: row.email } : null;
  }
}
