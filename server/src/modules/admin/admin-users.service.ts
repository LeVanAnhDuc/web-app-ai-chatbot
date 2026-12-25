import { Injectable } from '@nestjs/common';
import type {
  AdminUserDetail,
  AdminUserPage,
  PublicUser,
  UserRole,
} from '@ai-chatbot/shared';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { containsAll } from '../search/search.service.js';
import { utcDay } from '../usage/days.js';
import { UsageService } from '../usage/usage.service.js';

/** Accounts as an admin sees them. Callers must be behind AdminGuard. */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usage: UsageService,
  ) {}

  /**
   * One page of the accounts whose email contains `q`, ordered by email, with the
   * tokens of the UTC day of `now`. `page` counts from 1; past the end it is empty.
   */
  async list(
    opts: { q: string; page: number; size: number },
    now: Date,
  ): Promise<AdminUserPage> {
    // Emails are stored trimmed and in lower case. Postgres refuses a NUL.
    const q = opts.q.replaceAll('\u0000', '').trim().toLowerCase();
    const where = q
      ? Prisma.sql`WHERE ${containsAll(Prisma.sql`email`, [q])}`
      : Prisma.empty;
    // The page is cut first, so usage is only added up for its accounts.
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<
        { id: string; email: string; role: UserRole; tokensToday: bigint }[]
      >`
        SELECT u.id, u.email, u.role::text AS role,
               (SELECT coalesce(sum(d."inputTokens" + d."outputTokens"), 0)::bigint
                FROM "UsageDaily" d
                WHERE d."userId" = u.id AND d.day = ${utcDay(now)}::date) AS "tokensToday"
        FROM (
          SELECT id, email, role FROM "User" ${where}
          ORDER BY email
          LIMIT ${opts.size} OFFSET ${(opts.page - 1) * opts.size}
        ) u
        ORDER BY u.email`,
      this.prisma.$queryRaw<[{ total: number }]>`
        SELECT count(*)::int AS total FROM "User" ${where}`,
    ]);
    return {
      items: rows.map((r) => ({ ...r, tokensToday: Number(r.tokensToday) })),
      total,
    };
  }

  async read(id: string, now: Date): Promise<AdminUserDetail> {
    const user = isUuid(id)
      ? await this.prisma.user.findUnique({
          where: { id },
          select: { id: true, email: true, role: true, createdAt: true },
        })
      : null;
    if (!user) throw notFound();
    const [today, limits, history] = await Promise.all([
      this.usage.today(user.id, now),
      this.usage.ownLimits(user.id),
      this.usage.history(user.id, now),
    ]);
    return {
      user: { ...user, createdAt: user.createdAt.toISOString() },
      today,
      limits,
      history,
    };
  }

  /**
   * Nobody changes their own role, and of two admins who take it from each other
   * only the first succeeds, so one admin is always left (ADR-0013).
   */
  async setRole(
    callerId: string,
    id: string,
    role: UserRole,
  ): Promise<PublicUser> {
    if (!isUuid(id)) throw notFound();
    // Postgres reads an upper-case uuid as the same account.
    if (id.toLowerCase() === callerId) {
      throw new ApiException(409, { code: 'OWN_ROLE' });
    }
    return this.prisma.$transaction(async (tx) => {
      // One ordered lock for the admins and the account: taken apart, two changes
      // could deadlock over an account that has just been promoted.
      const rows = await tx.$queryRaw<{ id: string; role: UserRole }[]>`
        SELECT id, role::text AS role FROM "User"
        WHERE role = 'admin' OR id = ${id}::uuid
        ORDER BY id FOR UPDATE`;
      const byId = new Map(rows.map((r) => [r.id, r.role]));
      // The guard's answer may be old by now: another change could have been first.
      if (byId.get(callerId) !== 'admin') throw notFound();
      if (!byId.has(id.toLowerCase())) throw notFound();
      return tx.user.update({
        where: { id },
        data: { role },
        select: { id: true, email: true, role: true },
      });
    });
  }
}
