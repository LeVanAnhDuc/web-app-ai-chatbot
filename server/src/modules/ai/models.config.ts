import { CONTEXT_CHARS_DEFAULT } from '@ai-chatbot/shared';
import type { ModelInfo } from '@ai-chatbot/shared';

export interface ModelConfig extends ModelInfo {
  /** The id the provider API expects. Server-side only - never sent to the client. */
  providerModelId: string;
  /** Max characters of history sent with a request (trimmed by Task 4). */
  contextChars: number;
  /**
   * Max characters of attached files and of pages an answer made, on top of `contextChars`;
   * REFERENCE_CHARS_DEFAULT when left out.
   */
  referenceChars?: number;
}

/** What a client may know of a model: no provider ids or limits. */
export const toInfo = ({
  id,
  provider,
  label,
  descriptionKey,
  chatOnly,
  images,
}: ModelConfig): ModelInfo => ({
  id,
  provider,
  label,
  descriptionKey,
  ...(chatOnly && { chatOnly }),
  ...(images && { images }),
});

export const REFERENCE_CHARS_DEFAULT = 40_000;

/** Groq allows 8,000 tokens a minute for each model, the answer included. */
const GROQ_CONTEXT_CHARS = 12_000;

/**
 * Who stands in for a model that fails, best first (FR-34): good Vietnamese and tools,
 * then free of the limits that most often are the reason. A model that is not named here
 * never does.
 */
export const FALLBACK_ORDER = [
  'gemini-flash-lite',
  'vaaya-deepseek-v4-1-flash',
  'gemma-4-26b',
  'vaaya-gemma-4-26b',
  'nemotron-super-vl',
  'nemotron-lightning',
  'vaaya-gpt-oss-120b',
  'gemini-3-1-flash-lite',
  'groq-gpt-oss-120b',
  'cloudflare-gpt-oss-120b',
];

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
 * NOT usable: `@cf/zai-org/glm-4.7-flash` and `@cf/openai/gpt-oss-20b` often end that
 * step without an answer (numbers in ADR-0022). A model added there also has to accept
 * what workers-ai.ts sends.
 *
 * `chatOnly` is for a model that chats well but fails with tools, most often in that
 * step. Tried the same day (ADR-0023); every other model below passed all of it.
 *
 * `images` is for a model that read text and shapes in a test picture right, tried the same
 * day; Qwen on Groq took one and described it wrong, the others refused or were not tried.
 *
 * A model that several providers offer has the provider in its label: answers and
 * usage are listed by label alone.
 */
export const MODELS: ModelConfig[] = [
  {
    id: 'gemini-flash-lite',
    provider: 'gemini',
    label: 'Gemini 3.5 Flash-Lite',
    descriptionKey: 'models.gemini-flash-lite.description',
    providerModelId: 'gemini-3.5-flash-lite',
    contextChars: CONTEXT_CHARS_DEFAULT,
    images: true,
  },
  {
    id: 'gemini-3-1-flash-lite',
    provider: 'gemini',
    label: 'Gemini 3.1 Flash-Lite',
    descriptionKey: 'models.gemini-3-1-flash-lite.description',
    providerModelId: 'gemini-3.1-flash-lite',
    contextChars: CONTEXT_CHARS_DEFAULT,
    chatOnly: true,
    images: true,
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
    id: 'nemotron-super-vl',
    provider: 'openrouter',
    label: 'Nemotron 3.5 Super VL',
    descriptionKey: 'models.nemotron-super-vl.description',
    providerModelId: 'nvidia/nemotron-3.5-super-vl:free',
    contextChars: CONTEXT_CHARS_DEFAULT,
  },
  {
    id: 'gemma-4-26b',
    provider: 'cloudflare',
    label: 'Gemma 4 26B · Cloudflare',
    descriptionKey: 'models.gemma-4-26b.description',
    providerModelId: '@cf/google/gemma-4-26b-a4b-it',
    contextChars: CONTEXT_CHARS_DEFAULT,
    images: true,
  },
  {
    id: 'cloudflare-gpt-oss-120b',
    provider: 'cloudflare',
    label: 'GPT-OSS 120B · Cloudflare',
    descriptionKey: 'models.cloudflare-gpt-oss-120b.description',
    providerModelId: '@cf/openai/gpt-oss-120b',
    contextChars: CONTEXT_CHARS_DEFAULT,
    chatOnly: true,
  },
  {
    id: 'vaaya-deepseek-v4-1-flash',
    provider: 'vaaya',
    label: 'DeepSeek V4.1 Flash',
    descriptionKey: 'models.vaaya-deepseek-v4-1-flash.description',
    providerModelId: 'deepseek/deepseek-v4.1-flash:free',
    contextChars: CONTEXT_CHARS_DEFAULT,
    images: true,
  },
  {
    id: 'vaaya-gpt-oss-120b',
    provider: 'vaaya',
    label: 'GPT-OSS 120B · Vaaya',
    descriptionKey: 'models.vaaya-gpt-oss-120b.description',
    providerModelId: 'openai/gpt-oss-120b:free',
    contextChars: CONTEXT_CHARS_DEFAULT,
  },
  {
    id: 'vaaya-gemma-4-26b',
    provider: 'vaaya',
    label: 'Gemma 4 26B · Vaaya',
    descriptionKey: 'models.vaaya-gemma-4-26b.description',
    providerModelId: 'google/gemma-4-26b-a4b-it:free',
    contextChars: CONTEXT_CHARS_DEFAULT,
    images: true,
  },
  {
    id: 'groq-gpt-oss-120b',
    provider: 'groq',
    label: 'GPT-OSS 120B · Groq',
    descriptionKey: 'models.groq-gpt-oss-120b.description',
    providerModelId: 'openai/gpt-oss-120b',
    contextChars: GROQ_CONTEXT_CHARS,
    referenceChars: 0,
    chatOnly: true,
  },
  {
    id: 'groq-qwen-3-8-27b',
    provider: 'groq',
    label: 'Qwen 3.8 27B',
    descriptionKey: 'models.groq-qwen-3-8-27b.description',
    providerModelId: 'qwen/qwen3.8-27b',
    contextChars: GROQ_CONTEXT_CHARS,
    referenceChars: 0,
    chatOnly: true,
  },
];
