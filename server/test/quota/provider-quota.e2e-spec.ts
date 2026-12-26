import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ProviderQuotaService } from '../../src/modules/quota/provider-quota.service.js';
import { UsageService } from '../../src/modules/usage/usage.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';
/** 07:30 UTC is still the day before in California; 08:30 is not. */
const BEFORE = new Date('2025-03-05T07:30:00Z');
const AFTER = new Date('2025-03-05T08:30:00Z');

describe.skipIf(!hasDb)('provider quotas (DB)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Only this key: the other provider would be asked over the network.
    app = await createTestApp({ GEMINI_API_KEY: 'k' });
    await resetDb(app.get(PrismaService));
  });

  afterAll(async () => {
    await app?.close();
  });

  it('reads back what was counted on the same Pacific day', async () => {
    await app.get(PrismaService).providerLimit.create({
      data: { modelId: MODEL, requestsPerDay: 1000 },
    });
    await app.get(UsageService).record({
      userId: '11111111-1111-4111-8111-111111111111',
      modelId: MODEL,
      startedAt: BEFORE,
      usage: {
        inputTokens: 5,
        outputTokens: 7,
        charged: false,
        requests: 1,
      },
    });
    const read = async (now: Date) =>
      (await app.get(ProviderQuotaService).readAll(now)).map((card) => ({
        provider: card.provider,
        status: card.status,
        numbers: card.metrics
          .filter((m) => m.modelId === MODEL)
          .map((m) => [m.kind, m.used, m.limit]),
      }));

    expect(await read(BEFORE)).toEqual([
      {
        provider: 'gemini',
        status: 'ok',
        numbers: [
          ['requests', 1, 1000],
          ['tokens', 12, null],
        ],
      },
    ]);
    expect((await read(AFTER))[0].numbers).toEqual([
      ['requests', 0, 1000],
      ['tokens', 0, null],
    ]);
  });

  it('counts Workers AI on the UTC day', async () => {
    const withKey = await createTestApp({
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      CLOUDFLARE_API_TOKEN: 't',
    });
    try {
      await withKey.get(UsageService).record({
        userId: '11111111-1111-4111-8111-111111111111',
        modelId: 'gemma-4-26b',
        startedAt: BEFORE,
        usage: { inputTokens: 5, outputTokens: 7, charged: false, requests: 1 },
      });
      const quotas = withKey.get(ProviderQuotaService);
      await quotas.setLimit('gemma-4-26b', {
        requestsPerDay: null,
        tokensPerDay: 500,
      });

      // The Pacific day changes between the two, the UTC day does not.
      for (const now of [BEFORE, AFTER]) {
        const [card] = await quotas.readAll(now);
        expect(card.provider).toBe('cloudflare');
        expect(
          card.metrics
            .filter((m) => m.modelId === 'gemma-4-26b')
            .map((m) => [m.kind, m.used, m.limit]),
        ).toEqual([
          ['requests', 1, null],
          ['tokens', 12, 500],
        ]);
      }
    } finally {
      await withKey.close();
    }
  });

  it('asks through the fetch of the moment, so a test can replace it', async () => {
    const withKey = await createTestApp({ OPENROUTER_API_KEY: 'k' });
    const fetchFn = vi.fn<typeof fetch>(async () =>
      Response.json({
        data: { free_model_daily_requests: { used: 3, limit: 50 } },
      }),
    );
    vi.stubGlobal('fetch', fetchFn);
    try {
      const [card] = await withKey.get(ProviderQuotaService).readAll(BEFORE);
      expect(card).toMatchObject({
        provider: 'openrouter',
        status: 'ok',
        metrics: [{ used: 3, limit: 50 }],
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      await withKey.close();
    }
  });
});
