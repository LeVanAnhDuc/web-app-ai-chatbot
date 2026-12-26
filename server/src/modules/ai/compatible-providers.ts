import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

type Factory = (providerModelId: string) => LanguageModel;

/** Groq (ADR-0023). Its models are chat-only: they call tools that they were told not to. */
export function createGroq(apiKey: string): Factory {
  const provider = createOpenAICompatible({
    name: 'groq',
    baseURL: 'https://api.groq.com/openai/v1',
    apiKey,
    // Without it a stream reports no tokens and usage is only estimated.
    includeUsage: true,
    // Reasoning is never shown, yet it counts against the tokens per minute.
    // GPT-OSS cannot turn it off.
    transformRequestBody: (body) => ({
      ...body,
      reasoning_effort: String(body.model).startsWith('qwen/') ? 'none' : 'low',
    }),
  });
  return (id) => provider.chatModel(id);
}

/** Vaaya, a gateway to models of others (ADR-0023). */
export function createVaaya(apiKey: string): Factory {
  const provider = createOpenAICompatible({
    name: 'vaaya',
    baseURL: 'https://vaaya.ai/api/llm/v1',
    apiKey,
    includeUsage: true,
  });
  return (id) => provider.chatModel(id);
}
