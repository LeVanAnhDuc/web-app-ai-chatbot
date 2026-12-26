import { describe, expect, it, vi } from 'vitest';
import type { ModelCatalog } from '../../ai/model-catalog.service.js';
import type { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { CloudflareQuotaAdapter } from './cloudflare.adapter.js';

describe('CloudflareQuotaAdapter', () => {
  it('counts its own models on the UTC day', async () => {
    const findUsage = vi.fn(async () => [
      { modelId: 'c1', requests: 4, tokens: 900n },
    ]);
    const adapter = new CloudflareQuotaAdapter(
      {
        providerUsageDaily: { findMany: findUsage },
        providerLimit: {
          findMany: async () => [
            { modelId: 'c1', requestsPerDay: null, tokensPerDay: 5000 },
          ],
        },
      } as unknown as PrismaService,
      {
        available: () => [
          { id: 'c1', provider: 'cloudflare', label: 'C1', descriptionKey: '' },
          { id: 'g1', provider: 'gemini', label: 'G1', descriptionKey: '' },
        ],
      } as unknown as ModelCatalog,
    );

    // Still 23 December in California.
    const metrics = await adapter.read(new Date('2026-12-24T07:30:00Z'));

    expect(findUsage).toHaveBeenCalledWith({
      where: { modelId: { in: ['c1'] }, day: new Date('2026-12-24T00:00:00Z') },
    });
    expect(metrics.map((m) => [m.kind, m.used, m.limit, m.resetsAt])).toEqual([
      ['requests', 4, null, '2026-12-25T00:00:00.000Z'],
      ['tokens', 900, 5000, '2026-12-25T00:00:00.000Z'],
    ]);
  });
});
