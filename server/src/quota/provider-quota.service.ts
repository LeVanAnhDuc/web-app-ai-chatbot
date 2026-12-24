import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ProviderQuota } from '@ai-chatbot/shared';
import { ModelCatalog } from '../ai/model-catalog.service.js';
import {
  PROVIDER_QUOTA_ADAPTERS,
  ProviderQuotaAdapter,
} from './provider-quota.adapter.js';

@Injectable()
export class ProviderQuotaService {
  private readonly logger = new Logger('ProviderQuotaService');

  constructor(
    private readonly catalog: ModelCatalog,
    @Inject(PROVIDER_QUOTA_ADAPTERS)
    private readonly adapters: ProviderQuotaAdapter[],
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
