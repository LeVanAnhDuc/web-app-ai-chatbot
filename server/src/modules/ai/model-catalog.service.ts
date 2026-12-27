import { Inject, Injectable } from '@nestjs/common';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { LanguageModel } from 'ai';
import type { ModelInfo, ProviderId } from '@ai-chatbot/shared';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { createGroq, createVaaya } from './compatible-providers.js';
import { MODELS } from './models.config.js';
import type { ModelConfig } from './models.config.js';
import { createWorkersAi } from './workers-ai.js';

type Factory = (providerModelId: string) => LanguageModel;

@Injectable()
export class ModelCatalog {
  private readonly factories: Partial<Record<ProviderId, Factory>> = {};
  private readonly overrides = new Map<string, LanguageModel>();

  constructor(@Inject(ENV) env: Env) {
    // Keys stay inside the provider factories and the quota adapters.
    if (env.GEMINI_API_KEY) {
      const google = createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY });
      this.factories.gemini = (id) => google(id);
    }
    if (env.OPENROUTER_API_KEY) {
      const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY });
      this.factories.openrouter = (id) => openrouter.chat(id);
    }
    if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN) {
      this.factories.cloudflare = createWorkersAi({
        accountId: env.CLOUDFLARE_ACCOUNT_ID,
        apiToken: env.CLOUDFLARE_API_TOKEN,
      });
    }
    if (env.GROQ_API_KEY) this.factories.groq = createGroq(env.GROQ_API_KEY);
    if (env.VAAYA_API_KEY) {
      this.factories.vaaya = createVaaya(env.VAAYA_API_KEY);
    }
  }

  /** Models whose provider key is set, in config order. No provider ids or limits. */
  available(): ModelInfo[] {
    return MODELS.filter((m) => this.factories[m.provider]).map(
      ({ id, provider, label, descriptionKey, chatOnly, images }) => ({
        id,
        provider,
        label,
        descriptionKey,
        ...(chatOnly && { chatOnly }),
        ...(images && { images }),
      }),
    );
  }

  /** null when the model is unknown or its provider key is not set. */
  resolve(
    modelId: string,
  ): { config: ModelConfig; model: LanguageModel } | null {
    const config = MODELS.find((m) => m.id === modelId);
    const factory = config && this.factories[config.provider];
    if (!config || !factory) return null;
    const model =
      this.overrides.get(modelId) ?? factory(config.providerModelId);
    return { config, model };
  }

  /** Test-only: replace the model behind an id (its provider key must still be set). */
  overrideForTests(models: Record<string, LanguageModel>): void {
    for (const [id, model] of Object.entries(models)) {
      this.overrides.set(id, model);
    }
  }
}
