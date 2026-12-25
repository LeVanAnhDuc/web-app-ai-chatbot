import { Injectable } from '@nestjs/common';
import type { PublicUser } from '@ai-chatbot/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PasswordHasher } from './password-hasher.js';

/** The only fields of a row that may leave the server. */
function toPublicUser({ id, email, role }: PublicUser): PublicUser {
  return { id, email, role };
}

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
      return toPublicUser(row);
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
    return toPublicUser(row);
  }

  async findById(id: string): Promise<PublicUser | null> {
    const row = await this.prisma.user.findUnique({ where: { id } });
    return row ? toPublicUser(row) : null;
  }

  /** FR-15. '' when the user never wrote any (or no longer exists). */
  async getInstructions(userId: string): Promise<string> {
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { instructions: true },
    });
    return row?.instructions ?? '';
  }

  /** `text` must already be cleaned and within INSTRUCTIONS_MAX. */
  async setInstructions(userId: string, text: string): Promise<void> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId },
      data: { instructions: text },
    });
    // A valid token of a deleted account: nothing was saved, so do not say so.
    if (count === 0) throw new ApiException(401, { code: 'UNAUTHENTICATED' });
  }
}
