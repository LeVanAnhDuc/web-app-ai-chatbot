import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

/**
 * Sent on every request: the default of Workers AI is undocumented for our models,
 * and 256 for some others, which would cut answers short without an error.
 */
const MAX_COMPLETION_TOKENS = 8_192;

/** The OpenAI-compatible REST API of Cloudflare Workers AI (ADR-0022). */
export function createWorkersAi(options: {
  accountId: string;
  apiToken: string;
}): (providerModelId: string) => LanguageModel {
  const provider = createOpenAICompatible({
    name: 'cloudflare',
    baseURL: `https://api.cloudflare.com/client/v4/accounts/${options.accountId}/ai/v1`,
    apiKey: options.apiToken,
    // Without it a stream reports no tokens and usage is only estimated.
    includeUsage: true,
    transformRequestBody: (body) => ({
      ...body,
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      // Reasoning is never shown (chat design 5.3), yet it would use up the free
      // neurons and the time allowed until the first text.
      chat_template_kwargs: { enable_thinking: false },
    }),
  });
  return (id) => provider.chatModel(id);
}
