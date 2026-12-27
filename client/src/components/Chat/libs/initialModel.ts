import type { ModelInfo } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';

/**
 * The model a chat inside a project starts on (FR-18): the one that gave its last answer,
 * else the project's default, else the choice remembered for chats outside. One that is no
 * longer offered is skipped.
 */
export function initialModel(input: {
  models: ModelInfo[];
  lastAnswerModelId: string | null;
  projectDefault: string | null;
  globalChoice: string | null;
}): ModelInfo | null {
  const { models, lastAnswerModelId, projectDefault, globalChoice } = input;
  for (const id of [lastAnswerModelId, projectDefault, globalChoice]) {
    const model = models.find((m) => m.id === id);
    if (model) return model;
  }
  return models[0] ?? null;
}

/**
 * The model of the newest answer. A failed attempt is no answer, and of two compared ones
 * only the picked one is. When another model stood in, it is the one that was chosen.
 */
export function lastAnswerModel(messages: ChatMessage[]): string | null {
  const answer = messages.findLast(
    ({ role, metadata }) =>
      role === 'assistant' &&
      metadata?.modelId &&
      metadata.status !== 'error' &&
      (!metadata.compare || metadata.compare.picked === true),
  );
  return answer?.metadata?.fallback?.from ?? answer?.metadata?.modelId ?? null;
}
