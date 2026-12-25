import { Injectable } from '@nestjs/common';
import type { QuotaMetric } from '@ai-chatbot/shared';
import { ModelCatalog } from '../../ai/model-catalog.service.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { nextPacificMidnight, pacificDay } from '../../usage/days.js';
import { ProviderQuotaAdapter } from './provider-quota.adapter.js';

/**
 * Gemini reports no quota, so this is our own count against the limits an admin
 * typed in. Use of the key outside this app is not in it.
 */
@Injectable()
export class GeminiQuotaAdapter extends ProviderQuotaAdapter {
  readonly provider = 'gemini';
  readonly editable = true;

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: ModelCatalog,
  ) {
    super();
  }

  async read(now: Date): Promise<QuotaMetric[]> {
    const models = this.catalog
      .available()
      .filter((m) => m.provider === this.provider);
    const modelId = { in: models.map((m) => m.id) };
    const day = new Date(`${pacificDay(now)}T00:00:00Z`);
    const [usage, limits] = await Promise.all([
      this.prisma.providerUsageDaily.findMany({ where: { modelId, day } }),
      this.prisma.providerLimit.findMany({ where: { modelId } }),
    ]);

    return models.flatMap(({ id, label }): QuotaMetric[] => {
      const count = usage.find((row) => row.modelId === id);
      const limit = limits.find((row) => row.modelId === id);
      const common = {
        window: 'day',
        modelId: id,
        modelLabel: label,
        source: 'counted',
        observedAt: now.toISOString(),
        resetsAt: nextPacificMidnight(now).toISOString(),
        editable: this.editable,
      } as const;
      return [
        {
          ...common,
          kind: 'requests',
          used: count?.requests ?? 0,
          limit: limit?.requestsPerDay ?? null,
        },
        {
          ...common,
          kind: 'tokens',
          used: Number(count?.tokens ?? 0),
          limit: limit?.tokensPerDay ?? null,
        },
      ];
    });
  }
}
