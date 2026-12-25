import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ProviderQuota } from '@ai-chatbot/shared';
import { ModelCatalog } from '../ai/model-catalog.service.js';
import { MODELS } from '../ai/models.config.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import {
  PROVIDER_QUOTA_ADAPTERS,
  ProviderQuotaAdapter,
} from './adapters/provider-quota.adapter.js';

@Injectable()
export class ProviderQuotaService {
  private readonly logger = new Logger('ProviderQuotaService');

  constructor(
    private readonly catalog: ModelCatalog,
    @Inject(PROVIDER_QUOTA_ADAPTERS)
    private readonly adapters: ProviderQuotaAdapter[],
    private readonly prisma: PrismaService,
  ) {}

  /** One card per provider in use: its key is set and the catalog has a model of it. */
  async readAll(now: Date): Promise<ProviderQuota[]> {
    const inUse = new Set(this.catalog.available().map((m) => m.provider));
    return Promise.all(
      this.adapters
        .filter((adapter) => inUse.has(adapter.provider))
        .map((adapter) => this.readOne(adapter, now)),
    );
  }

  /**
   * What an admin says the provider allows the key per day (ADR-0014). Refused
   * for a model whose provider reports its limit: nothing would read the value.
   */
  async setLimit(
    modelId: string,
    limit: { requestsPerDay: number | null; tokensPerDay: number | null },
  ): Promise<void> {
    const provider = MODELS.find((m) => m.id === modelId)?.provider;
    if (!this.adapters.find((a) => a.provider === provider)?.editable) {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { modelId: 'MODEL_UNAVAILABLE' },
      });
    }
    await this.prisma.providerLimit.upsert({
      where: { modelId },
      create: { modelId, ...limit },
      update: limit,
    });
  }

  /** Never throws: a provider that fails only loses its own card. */
  private async readOne(
    adapter: ProviderQuotaAdapter,
    now: Date,
  ): Promise<ProviderQuota> {
    const { provider } = adapter;
    try {
      return { provider, status: 'ok', metrics: await adapter.read(now) };
    } catch (err) {
      // Only the code: a message could hold a key or a provider's answer.
      const code = (err as { code?: unknown } | null)?.code;
      this.logger.warn(
        `quota of ${provider} unavailable (${typeof code === 'string' ? code : 'unknown'})`,
      );
      return { provider, status: 'unavailable', metrics: [] };
    }
  }
}
