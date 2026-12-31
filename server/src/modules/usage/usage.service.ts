import { Injectable, Logger } from '@nestjs/common';
import { TOP_USERS, USAGE_DAYS } from '@ai-chatbot/shared';
import type {
  AdminStats,
  AdminUserDetail,
  ModelLimitRow,
  UsageDay,
  UsageHistory,
  UsageToday,
} from '@ai-chatbot/shared';
import { ModelSwitchesService } from '../ai/model-switches.service.js';
import { MODELS } from '../ai/models.config.js';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { nextUtcMidnight, pacificDay, utcDay } from './days.js';

/** What one answer used, in one model call or in several. */
export interface CallUsage {
  inputTokens: number;
  outputTokens: number;
  /** Goes to the user's counter. */
  charged: boolean;
  /** Requests the provider counts: one for each step of an answer with tools. */
  requests: number;
}

export interface UsageEntry {
  userId: string;
  modelId: string;
  /** When the turn started: it decides the day, whenever the answer ended. */
  startedAt: Date;
  usage: CallUsage;
  /** 0 for the rest of an answer after an approval: its turn is counted. Else 1. */
  turns?: 0 | 1;
}

/** A new daily limit; null removes it. */
export type LimitChange = Pick<ModelLimitRow, 'modelId' | 'dailyTokens'>;

/**
 * The codes of a failed query, never its message or values (NFR-SEC-02). Raw SQL
 * always fails with P2010; the database's own code behind it says why.
 */
function errorCodes(err: unknown): string {
  const { code, meta } = (err ?? {}) as {
    code?: unknown;
    meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
  };
  const codes = [code, meta?.driverAdapterError?.cause?.originalCode];
  return codes.filter((c) => typeof c === 'string').join(' ') || 'unknown';
}

/** A UTC day is always this long. */
const DAY_MS = 86_400_000;

/** How a model is shown. One that left the config is named by its id. */
function labelled(modelId: string) {
  const config = MODELS.find((m) => m.id === modelId);
  return {
    modelId,
    label: config?.label ?? modelId,
    provider: config?.provider ?? null,
  };
}

const MODEL_IDS = MODELS.map((m) => m.id);

/** Limits are only for models of the config. */
function assertKnown(changes: LimitChange[]): void {
  if (!changes.every((c) => MODEL_IDS.includes(c.modelId))) {
    throw new ApiException(400, {
      code: 'VALIDATION_FAILED',
      fields: { limits: 'MODEL_UNAVAILABLE' },
    });
  }
}

/** Always the same order: two saves at once could otherwise deadlock. */
function inOrder(changes: LimitChange[]): LimitChange[] {
  return changes.toSorted((a, b) => (a.modelId < b.modelId ? -1 : 1));
}

/** The USAGE_DAYS UTC days that end with the one of `now`, oldest first. */
const historyDays = (now: Date): string[] =>
  Array.from({ length: USAGE_DAYS }, (_, i) =>
    utcDay(new Date(now.getTime() - (USAGE_DAYS - 1 - i) * DAY_MS)),
  );

const historyRange = (now: Date) => ({
  gte: new Date(historyDays(now)[0]!),
  lte: new Date(utcDay(now)),
});

/** One row for each day and model that was used, by model id. */
function toHistory(
  rows: {
    day: Date;
    modelId: string;
    inputTokens: bigint;
    outputTokens: bigint;
    turns: number;
  }[],
  now: Date,
): UsageHistory {
  const days = historyDays(now);
  const byDay = new Map<string, UsageDay['models']>(
    days.map((day) => [day, []]),
  );
  for (const row of rows) {
    byDay.get(utcDay(row.day))!.push({
      modelId: row.modelId,
      tokens: Number(row.inputTokens + row.outputTokens),
      turns: row.turns,
    });
  }
  const used = new Set(rows.map((r) => r.modelId));
  const modelIds = new Set([
    ...MODEL_IDS.filter((id) => used.has(id)),
    ...used,
  ]);
  return {
    days: days.map((day) => ({ day, models: byDay.get(day)! })),
    models: [...modelIds].map(labelled),
  };
}

/** Counts per day, never per call (ADR-0012). */
@Injectable()
export class UsageService {
  private readonly logger = new Logger('UsageService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly models: ModelSwitchesService,
  ) {}

  /**
   * The UTC day of `now`: every available model, then those used that day which
   * are not available any more.
   */
  async today(userId: string, now: Date): Promise<UsageToday> {
    const [available, limits, rows] = await Promise.all([
      this.models.available(),
      this.limitsFor(userId),
      this.prisma.usageDaily.findMany({
        where: { userId, day: new Date(utcDay(now)) },
        orderBy: { modelId: 'asc' },
      }),
    ]);
    const byModel = new Map(rows.map((r) => [r.modelId, r]));
    const modelIds = new Set([
      ...available.map((m) => m.id),
      ...byModel.keys(),
    ]);
    return {
      resetsAt: nextUtcMidnight(now).toISOString(),
      models: [...modelIds].map((modelId) => {
        const row = byModel.get(modelId);
        return {
          ...labelled(modelId),
          used: row ? Number(row.inputTokens + row.outputTokens) : 0,
          limit: limits.get(modelId) ?? null,
          turns: row?.turns ?? 0,
        };
      }),
    };
  }

  /**
   * The USAGE_DAYS UTC days that end with the one of `now`, oldest first, and
   * the models used in them: those of the config in its order, then the others.
   */
  async history(userId: string, now: Date): Promise<UsageHistory> {
    const rows = await this.prisma.usageDaily.findMany({
      where: { userId, day: historyRange(now) },
      orderBy: { modelId: 'asc' },
    });
    return toHistory(rows, now);
  }

  /** Every account together, for admins. */
  async stats(now: Date): Promise<AdminStats> {
    const day = historyRange(now);
    const [byModel, active, total, joined, files, top] = await Promise.all([
      this.prisma.usageDaily.groupBy({
        by: ['day', 'modelId'],
        where: { day },
        _sum: { inputTokens: true, outputTokens: true, turns: true },
        orderBy: { modelId: 'asc' },
      }),
      this.prisma.$queryRaw<{ day: string; users: number }[]>`
        SELECT day::text AS day, count(DISTINCT "userId")::int AS users
        FROM "UsageDaily"
        WHERE day >= ${utcDay(day.gte)}::date AND day <= ${utcDay(day.lte)}::date
        GROUP BY day`,
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: day.gte } } }),
      this.prisma.attachment.aggregate({
        _count: true,
        _sum: { stored: true },
      }),
      this.prisma.$queryRaw<
        { id: string; email: string; tokens: bigint; turns: number }[]
      >`
        SELECT u.id, u.email, t.tokens, t.turns
        FROM (
          SELECT "userId",
                 sum("inputTokens" + "outputTokens")::bigint AS tokens,
                 sum(turns)::int AS turns
          FROM "UsageDaily"
          WHERE day >= ${utcDay(day.gte)}::date AND day <= ${utcDay(day.lte)}::date
          GROUP BY "userId"
          ORDER BY tokens DESC, "userId"
          LIMIT ${TOP_USERS}
        ) t JOIN "User" u ON u.id = t."userId"
        ORDER BY t.tokens DESC, u.id`,
    ]);
    const history = toHistory(
      byModel.map(({ day, modelId, _sum }) => ({
        day,
        modelId,
        inputTokens: _sum.inputTokens ?? 0n,
        outputTokens: _sum.outputTokens ?? 0n,
        turns: _sum.turns ?? 0,
      })),
      now,
    );
    const usersOf = new Map(active.map((row) => [row.day, row.users]));
    return {
      history,
      activeUsers: history.days.map((d) => usersOf.get(d.day) ?? 0),
      users: { total, joined },
      files: { count: files._count, bytes: files._sum.stored ?? 0 },
      topUsers: top.map((row) => ({ ...row, tokens: Number(row.tokens) })),
    };
  }

  /**
   * Refuses a turn when the user has used up one of its models for the UTC day of
   * `now`. A soft limit: a turn that starts below it may end above (ADR-0012).
   */
  async assertWithinQuota(
    userId: string,
    modelIds: string[],
    now: Date,
  ): Promise<void> {
    const usedUp = await this.usedUp(userId, modelIds, now);
    if (usedUp.length > 0) {
      throw new ApiException(429, {
        code: 'QUOTA_EXCEEDED',
        modelIds: usedUp,
      });
    }
  }

  /** Those of `modelIds` the user has used up for the UTC day of `now`. */
  async usedUp(
    userId: string,
    modelIds: string[],
    now: Date,
  ): Promise<string[]> {
    const [limits, rows] = await Promise.all([
      this.limitsFor(userId),
      this.prisma.usageDaily.findMany({
        where: {
          userId,
          day: new Date(utcDay(now)),
          modelId: { in: modelIds },
        },
      }),
    ]);
    const used = new Map(
      rows.map((r) => [r.modelId, r.inputTokens + r.outputTokens]),
    );
    return modelIds.filter((id) => {
      const limit = limits.get(id);
      return limit !== undefined && (used.get(id) ?? 0n) >= limit;
    });
  }

  /**
   * Daily tokens by model: the user's own limit, else the default. A model that
   * is not in the map has no limit.
   */
  async limitsFor(userId: string): Promise<Map<string, number>> {
    const [defaults, own] = await Promise.all([
      this.prisma.modelLimit.findMany(),
      this.prisma.userModelLimit.findMany({ where: { userId } }),
    ]);
    return new Map(
      [...defaults, ...own].map((l) => [l.modelId, l.dailyTokens]),
    );
  }

  /** The default of every model, and how many accounts have a limit of their own. */
  async defaultLimits(): Promise<{
    limits: ModelLimitRow[];
    customAccounts: number;
  }> {
    const [limits, customAccounts] = await Promise.all([
      this.defaultRows(),
      this.prisma.user.count({
        where: { modelLimits: { some: { modelId: { in: MODEL_IDS } } } },
      }),
    ]);
    return { limits, customAccounts };
  }

  private async defaultRows(): Promise<ModelLimitRow[]> {
    const rows = await this.prisma.modelLimit.findMany();
    const limits = new Map(rows.map((r) => [r.modelId, r.dailyTokens]));
    return MODELS.map(({ id, label, provider }) => ({
      modelId: id,
      label,
      provider,
      dailyTokens: limits.get(id) ?? null,
    }));
  }

  /** The user's own limit of every model, beside the default. */
  async ownLimits(userId: string): Promise<AdminUserDetail['limits']> {
    const [defaults, rows] = await Promise.all([
      this.defaultRows(),
      this.prisma.userModelLimit.findMany({ where: { userId } }),
    ]);
    const own = new Map(rows.map((r) => [r.modelId, r.dailyTokens]));
    return defaults.map(({ dailyTokens, ...model }) => ({
      ...model,
      dailyTokens: own.get(model.modelId) ?? null,
      defaultTokens: dailyTokens,
    }));
  }

  /** Models that are not named keep their limit. All or nothing. */
  async setDefaultLimits(changes: LimitChange[]): Promise<void> {
    assertKnown(changes);
    await this.prisma.$transaction(async (tx) => {
      for (const { modelId, dailyTokens } of inOrder(changes)) {
        const where = { modelId };
        await (dailyTokens === null
          ? tx.modelLimit.deleteMany({ where })
          : tx.modelLimit.upsert({
              where,
              create: { modelId, dailyTokens },
              update: { dailyTokens },
            }));
      }
    });
  }

  /** Like `setDefaultLimits`, for one account; 404 when there is no such account. */
  async setOwnLimits(userId: string, changes: LimitChange[]): Promise<void> {
    assertKnown(changes);
    if (!isUuid(userId)) throw notFound();
    await this.prisma.$transaction(async (tx) => {
      // Locked, so the account cannot go away before its limits are written.
      const found = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM "User" WHERE id = ${userId}::uuid FOR KEY SHARE`;
      if (found.length === 0) throw notFound();
      for (const { modelId, dailyTokens } of inOrder(changes)) {
        await (dailyTokens === null
          ? tx.userModelLimit.deleteMany({ where: { userId, modelId } })
          : tx.userModelLimit.upsert({
              where: { userId_modelId: { userId, modelId } },
              create: { userId, modelId, dailyTokens },
              update: { dailyTokens },
            }));
      }
    });
  }

  /**
   * Adds one answer, all its model calls together, to the counters. Never throws:
   * a count that is lost must not break an answer. The two counters fail apart, so
   * the key's usage is kept even when the account was deleted meanwhile.
   */
  async record(entry: UsageEntry): Promise<void> {
    const { charged, requests } = entry.usage;
    await Promise.all([
      charged && this.counting(this.addToUser(entry)),
      requests > 0 && this.counting(this.addToProvider(entry)),
    ]);
  }

  private async counting(write: Promise<unknown>): Promise<void> {
    try {
      await write;
    } catch (err) {
      this.logger.error(`could not count usage (${errorCodes(err)})`);
    }
  }

  // One statement each, so calls that end together all add up.

  private async addToUser(entry: UsageEntry): Promise<void> {
    const { userId, modelId, startedAt, usage, turns = 1 } = entry;
    await this.prisma.$executeRaw`
      INSERT INTO "UsageDaily" AS t
        ("userId", "modelId", day, "inputTokens", "outputTokens", turns)
      VALUES (${userId}::uuid, ${modelId}, ${utcDay(startedAt)}::date,
        ${usage.inputTokens}::bigint, ${usage.outputTokens}::bigint, ${turns}::int)
      ON CONFLICT ("userId", day, "modelId") DO UPDATE SET
        "inputTokens" = t."inputTokens" + EXCLUDED."inputTokens",
        "outputTokens" = t."outputTokens" + EXCLUDED."outputTokens",
        turns = t.turns + EXCLUDED.turns`;
  }

  private async addToProvider(entry: UsageEntry): Promise<void> {
    const { modelId, startedAt, usage } = entry;
    const provider = MODELS.find((m) => m.id === modelId)?.provider;
    // Gemini resets its quota at midnight Pacific time, the others at 00:00 UTC.
    const day =
      provider === 'gemini' ? pacificDay(startedAt) : utcDay(startedAt);
    await this.prisma.$executeRaw`
      INSERT INTO "ProviderUsageDaily" AS t ("modelId", day, requests, tokens)
      VALUES (${modelId}, ${day}::date, ${usage.requests}::int,
        ${usage.inputTokens + usage.outputTokens}::bigint)
      ON CONFLICT ("modelId", day) DO UPDATE SET
        requests = t.requests + EXCLUDED.requests,
        tokens = t.tokens + EXCLUDED.tokens`;
  }
}
