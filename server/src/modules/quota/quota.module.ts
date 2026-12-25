import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { GeminiQuotaAdapter } from './adapters/gemini.adapter.js';
import { OpenRouterQuotaAdapter } from './adapters/openrouter.adapter.js';
import { PROVIDER_QUOTA_ADAPTERS } from './adapters/provider-quota.adapter.js';
import type { ProviderQuotaAdapter } from './adapters/provider-quota.adapter.js';
import { ProviderQuotaService } from './provider-quota.service.js';

@Module({
  imports: [AiModule],
  providers: [
    GeminiQuotaAdapter,
    {
      provide: PROVIDER_QUOTA_ADAPTERS,
      inject: [ENV, GeminiQuotaAdapter],
      // The admin page shows the cards in this order.
      useFactory: (
        env: Env,
        gemini: GeminiQuotaAdapter,
      ): ProviderQuotaAdapter[] => [
        // Looked up on each call, so a test can replace the global one later.
        new OpenRouterQuotaAdapter(env.OPENROUTER_API_KEY, (input, init) =>
          fetch(input, init),
        ),
        gemini,
      ],
    },
    ProviderQuotaService,
  ],
  exports: [ProviderQuotaService],
})
export class QuotaModule {}
