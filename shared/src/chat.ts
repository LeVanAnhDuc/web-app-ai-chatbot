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

/** A user message carries it only when a skill was used; its instructions never leave the server. */
export interface UserMetadata {
  skillName?: string;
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
  /** The skill called for this message (submit only). */
  skillId?: string;
}

export const MESSAGE_MAX = 20_000;
export const TITLE_MAX = 60;
/** Conversation.title is VARCHAR(100); Postgres counts code points. */
const TITLE_DB_MAX = 100;
export const CONTEXT_CHARS_DEFAULT = 24_000;
export const CONVERSATION_LOAD_LIMIT = 500;

/** A row of the history list; `lastMessageAt` is an ISO 8601 string. */
export interface ConversationSummary {
  id: string;
  title: string;
  lastMessageAt: string;
}

export interface ConversationPage {
  items: ConversationSummary[];
  nextCursor: string | null;
}

/** Longest title a user may set, in graphemes (the column also caps code points). */
export const TITLE_EDIT_MAX = 100;
export const LIST_DEFAULT = 20;
export const LIST_MAX = 100;

/** Trim and collapse every whitespace run to one space. */
export function normalizeTitle(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/** Title length in graphemes. */
export function titleLength(title: string): number {
  return Array.from(
    new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(title),
  ).length;
}

/** Conversation title from the first message: whitespace collapsed, cut at TITLE_MAX graphemes. */
export function makeTitle(firstMessage: string): string {
  const text = firstMessage.trim().replace(/\s+/g, ' ');
  const graphemes = Array.from(
    new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text),
    (s) => s.segment,
  );
  const codePoints = (s: string) => Array.from(s).length;
  if (graphemes.length <= TITLE_MAX && codePoints(text) <= TITLE_DB_MAX) {
    return text;
  }
  // Cut on grapheme boundaries: at most TITLE_MAX graphemes and, because the
  // column is VARCHAR(100) (code points), room left for the ellipsis.
  const kept: string[] = [];
  let used = 0;
  for (const g of graphemes.slice(0, TITLE_MAX)) {
    const n = codePoints(g);
    if (used + n > TITLE_DB_MAX - 1) break;
    kept.push(g);
    used += n;
  }
  return `${kept.join('')}…`;
}
