import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { Logger } from '@nestjs/common';
import type { ProviderId, QuotaMetric } from '@ai-chatbot/shared';
import { ModelCatalog } from '../ai/model-catalog.service.js';
import type { Env } from '../../config/env.js';
import type { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ProviderQuotaAdapter } from './adapters/provider-quota.adapter.js';
import { ProviderQuotaService } from './provider-quota.service.js';

const NOW = new Date('2026-12-24T07:02:00Z');
const METRIC: QuotaMetric = {
  kind: 'requests',
  window: 'day',
  used: 1,
  limit: 50,
  source: 'provider',
  observedAt: NOW.toISOString(),
  resetsAt: null,
  editable: false,
};

class FakeAdapter extends ProviderQuotaAdapter {
  readonly editable = false;
  constructor(
    readonly provider: ProviderId,
    readonly read: () => Promise<QuotaMetric[]> = async () => [METRIC],
  ) {
    super();
  }
}

const catalog = (keys: Partial<Env>) => new ModelCatalog(keys as Env);
/** Reading the cards never uses the database itself. */
const service = (keys: Partial<Env>, adapters: ProviderQuotaAdapter[]) =>
  new ProviderQuotaService(catalog(keys), adapters, {} as PrismaService);
const BOTH = { GEMINI_API_KEY: 'k', OPENROUTER_API_KEY: 'k' };

describe('ProviderQuotaService', () => {
  let warn: MockInstance;
  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the other cards when one adapter fails, and logs no message', async () => {
    const failing = new FakeAdapter('openrouter', async () => {
      throw Object.assign(new Error('secret body'), { code: 'HTTP_401' });
    });
    const quotas = service(BOTH, [failing, new FakeAdapter('gemini')]);

    expect(await quotas.readAll(NOW)).toEqual([
      { provider: 'openrouter', status: 'unavailable', metrics: [] },
      { provider: 'gemini', status: 'ok', metrics: [METRIC] },
    ]);
    expect(warn.mock.calls).toEqual([
      ['quota of openrouter unavailable (HTTP_401)'],
    ]);
  });

  it('has no card for a provider without a key, and does not ask it', async () => {
    const read = vi.fn(async () => [METRIC]);
    const quotas = service({ GEMINI_API_KEY: 'k' }, [
      new FakeAdapter('openrouter', read),
      new FakeAdapter('gemini'),
    ]);

    const cards = await quotas.readAll(NOW);

    expect(cards.map((c) => c.provider)).toEqual(['gemini']);
    expect(read).not.toHaveBeenCalled();
  });

  it('has no card for a provider with a key but no model', async () => {
    const quotas = service({ GROQ_API_KEY: 'k' }, [new FakeAdapter('groq')]);

    expect(await quotas.readAll(NOW)).toEqual([]);
  });
});
