import type { ErrorCode } from './errors';

export type ProviderId = 'gemini' | 'openrouter' | 'groq';

export interface ModelInfo {
  id: string;
  provider: ProviderId;
  label: string;
  descriptionKey: string;
}

export interface AssistantMetadata {
  modelId: string;
  status: 'complete' | 'stopped' | 'error';
  errorCode?: ErrorCode;
}

export interface ChatRequestBody {
  conversationId: string;
  isNew: boolean;
  modelId: string;
  trigger: 'submit-message' | 'regenerate-message';
  message?: {
    id: string;
    role: 'user';
    parts: { type: 'text'; text: string }[];
  };
}

export const MESSAGE_MAX = 20_000;
export const TITLE_MAX = 60;
export const CONTEXT_CHARS_DEFAULT = 24_000;
export const CONVERSATION_LOAD_LIMIT = 500;

/** Conversation title from the first message: whitespace collapsed, cut at TITLE_MAX graphemes. */
export function makeTitle(firstMessage: string): string {
  const text = firstMessage.trim().replace(/\s+/g, ' ');
  const graphemes = Array.from(
    new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text),
    (s) => s.segment,
  );
  if (graphemes.length <= TITLE_MAX) return text;
  return `${graphemes.slice(0, TITLE_MAX).join('')}…`;
}
