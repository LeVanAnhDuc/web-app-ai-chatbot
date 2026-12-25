import { describe, expect, it, vi } from 'vitest';
import type { ModelInfo } from '@ai-chatbot/shared';
import type { ModelCatalog } from '../../ai/model-catalog.service.js';
import type { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { GeminiQuotaAdapter } from './gemini.adapter.js';

/** Still 23 December in California. */
const NOW = new Date('2026-12-24T07:30:00Z');

const model = (id: string, provider: ModelInfo['provider']): ModelInfo => ({
  id,
  provider,
  label: `Label ${id}`,
  descriptionKey: `models.${id}.description`,
});

function setup(usage: unknown[], limits: unknown[]) {
  const findUsage = vi.fn(async () => usage);
  const findLimits = vi.fn(async () => limits);
  const adapter = new GeminiQuotaAdapter(
    {
      providerUsageDaily: { findMany: findUsage },
      providerLimit: { findMany: findLimits },
    } as unknown as PrismaService,
    {
      available: () => [
        model('g1', 'gemini'),
        model('g2', 'gemini'),
        model('o1', 'openrouter'),
      ],
    } as ModelCatalog,
  );
  return { adapter, findUsage, findLimits };
}

const counted = {
  window: 'day',
  source: 'counted',
  observedAt: '2026-12-24T07:30:00.000Z',
  resetsAt: '2026-12-24T08:00:00.000Z',
  editable: true,
};

describe('GeminiQuotaAdapter', () => {
  it('sets the counts of each model against the limits typed in', async () => {
    const { adapter } = setup(
      [{ modelId: 'g1', requests: 310, tokens: 1_240_000n }],
      [{ modelId: 'g1', requestsPerDay: 1000, tokensPerDay: null }],
    );
    const g1 = { ...counted, modelId: 'g1', modelLabel: 'Label g1' };
    const g2 = { ...counted, modelId: 'g2', modelLabel: 'Label g2' };

    expect(await adapter.read(NOW)).toEqual([
      { ...g1, kind: 'requests', used: 310, limit: 1000 },
      { ...g1, kind: 'tokens', used: 1_240_000, limit: null },
      { ...g2, kind: 'requests', used: 0, limit: null },
      { ...g2, kind: 'tokens', used: 0, limit: null },
    ]);
  });

  it('asks for the Pacific day and for its own models only', async () => {
    const { adapter, findUsage, findLimits } = setup([], []);

    await adapter.read(NOW);

    const modelId = { in: ['g1', 'g2'] };
    expect(findUsage).toHaveBeenCalledWith({
      where: { modelId, day: new Date('2026-12-23T00:00:00Z') },
    });
    expect(findLimits).toHaveBeenCalledWith({ where: { modelId } });
  });

  it('keeps a limit of 0', async () => {
    const { adapter } = setup(
      [],
      [{ modelId: 'g1', requestsPerDay: 0, tokensPerDay: 0 }],
    );

    const metrics = await adapter.read(NOW);

    expect(metrics.slice(0, 2).map((m) => m.limit)).toEqual([0, 0]);
  });
});
