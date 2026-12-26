import { CONTEXT_CHARS_DEFAULT } from '@ai-chatbot/shared';
import type { ModelInfo } from '@ai-chatbot/shared';

export interface ModelConfig extends ModelInfo {
  /** The id the provider API expects. Server-side only - never sent to the client. */
  providerModelId: string;
  /** Max characters of history sent with a request (trimmed by Task 4). */
  contextChars: number;
}

/**
 * Part 2 catalog. Ids are stable app ids (also stored in DB), deliberately
 * not the provider ids, so a retired provider model can be swapped without a
 * data migration. `descriptionKey` -> client/src/locales/vi.
 *
 * Verified 2026-12-21 with one real tiny request each (HTTP 200):
 *   gemini      gemini-3.5-flash-lite
 *   openrouter  nvidia/nemotron-3.5-lightning:free
 * NOT usable today: `gemini-2.5-flash` and `gemini-2.5-flash-lite` answer 404
 * "no longer available to new users". `gemini-3.5-flash` answered 503 (demand).
 * Free OpenRouter models are rate-limited upstream often (429 seen on
 * google/gemma-4-31b-it:free, z-ai/glm-5.3:free) - re-verify when picking.
 *
 * Tried 2026-12-26 on Workers AI (Vietnamese, a tool call, and the concluding step
 * with tools listed but `toolChoice: 'none'`):
 *   cloudflare  @cf/google/gemma-4-26b-a4b-it
 * NOT usable: `@cf/zai-org/glm-4.7-flash`, `@cf/openai/gpt-oss-120b` and `-20b` often
 * end that step without an answer (numbers in ADR-0022). A model added there also has to accept what workers-ai.ts sends.
 */
export const MODELS: ModelConfig[] = [
  {
    id: 'gemini-flash-lite',
    provider: 'gemini',
    label: 'Gemini 3.5 Flash-Lite',
    descriptionKey: 'models.gemini-flash-lite.description',
    providerModelId: 'gemini-3.5-flash-lite',
    contextChars: CONTEXT_CHARS_DEFAULT,
  },
  {
    id: 'nemotron-lightning',
    provider: 'openrouter',
    label: 'Nemotron 3.5 Lightning',
    descriptionKey: 'models.nemotron-lightning.description',
    providerModelId: 'nvidia/nemotron-3.5-lightning:free',
    contextChars: CONTEXT_CHARS_DEFAULT,
  },
  {
    id: 'gemma-4-26b',
    provider: 'cloudflare',
    label: 'Gemma 4 26B',
    descriptionKey: 'models.gemma-4-26b.description',
    providerModelId: '@cf/google/gemma-4-26b-a4b-it',
    contextChars: CONTEXT_CHARS_DEFAULT,
  },
];
