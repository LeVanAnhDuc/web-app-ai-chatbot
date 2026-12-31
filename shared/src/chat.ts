import type { AttachmentInfo } from './attachments';
import type { ErrorCode } from './errors';
import type { ProjectRef } from './projects';

export type ProviderId = 'gemini' | 'openrouter' | 'groq' | 'cloudflare' | 'vaaya';

export interface ModelInfo {
  id: string;
  provider: ProviderId;
  label: string;
  descriptionKey: string;
  /** Answers from the chat alone: it is never given the user's apps (ADR-0023). */
  chatOnly?: true;
  /** It can see images (FR-36). */
  images?: true;
}

export interface ModelList {
  /** What a turn may use. */
  models: ModelInfo[];
  /** The others of the app: only to name the answers they gave. */
  off: ModelInfo[];
}

export interface AssistantMetadata {
  modelId: string;
  /** `waiting`: a tool call of the answer waits for the user to allow it. */
  status: 'complete' | 'stopped' | 'error' | 'waiting';
  errorCode?: ErrorCode;
  /**
   * `modelId` answered in place of the model the user chose, which failed (FR-34). Null only in a
   * stream: none answered after all.
   */
  fallback?: { from: string; code: ErrorCode } | null;
  /** One of two answers to the same question; `picked` is null until the user has chosen. */
  compare?: { id: string; picked: boolean | null };
}

/** Whether the user can go on with this answer of a pair. A failed one is no context. */
export function isPickable(answer: { status: AssistantMetadata['status']; text: string }): boolean {
  return answer.status !== 'error' && answer.text.length > 0;
}

/**
 * Why a tool call has no result: it waits for the user, was refused by the user or by a rule,
 * may or may not have run, or the app has lost its connection.
 */
export type ToolOutcome = 'waiting' | 'denied' | 'blocked' | 'unknown' | 'needs_auth';

/** The `toolMetadata` of every tool part: what the user is shown about the tool. */
export interface ToolStepInfo {
  pluginId: string;
  /** The name of the app. */
  plugin: string;
  label: string;
  access: 'read' | 'write' | 'delete';
  /** The app is one the user added by its address. */
  custom?: true;
  /** Set by the server only; absent for a call that ran and for one that simply failed. */
  outcome?: ToolOutcome;
  /** The user allowed this call. */
  approved?: true;
}

/** As much of a message part as says what happened to a tool call. */
interface CallPart {
  type: string;
  state?: string;
  toolMetadata?: unknown;
}

const isCall = (part: { type: string }) => part.type === 'dynamic-tool';

/** It has a result or an error: it neither waits nor is still being written. */
const isSettled = (part: CallPart) =>
  part.state === 'output-available' || part.state === 'output-error';

/** Whether "Thử lại" goes on with this answer: failed or stopped, with a tool call that is settled. */
export function canContinue(answer: {
  status: AssistantMetadata['status'];
  parts: CallPart[];
}): boolean {
  return (
    (answer.status === 'error' || answer.status === 'stopped') &&
    answer.parts.some((part) => isCall(part) && isSettled(part))
  );
}

/** The parts to go on from: everything up to the last tool call; text after it is written again. */
export function keptParts<T extends { type: string }>(parts: T[]): T[] {
  return parts.slice(0, parts.map(isCall).lastIndexOf(true) + 1);
}

/** A call that is not `read` has a result, or nobody knows. */
export function hasWrites(parts: CallPart[]): boolean {
  return parts.some((part) => {
    const info = part.toolMetadata as Partial<ToolStepInfo> | undefined;
    return (
      isCall(part) &&
      (info?.access === 'write' || info?.access === 'delete') &&
      (part.state === 'output-available' || info.outcome === 'unknown')
    );
  });
}

/**
 * Which state of an answer somebody has seen: how many tool calls it has, and `?` when one waits
 * for the user. An answer changes under one id, but calls are only ever added to it. A call is
 * its id within one step: a model may use an id again in a later step, and of an id used twice in
 * one step the browser only hears once.
 */
export function answerVersion(parts: (CallPart & { toolCallId?: string })[]): string {
  const calls = new Set<string>();
  let step = 0;
  let waits = false;
  for (const part of parts) {
    if (part.type === 'step-start') step++;
    if (!isCall(part)) continue;
    calls.add(`${step} ${part.toolCallId}`);
    const info = part.toolMetadata as Partial<ToolStepInfo> | undefined;
    waits ||= part.state === 'input-available' && info?.outcome === 'waiting';
  }
  return `${calls.size}${waits ? '?' : ''}`;
}

/**
 * The text of a message: neighbouring text parts as they are, a blank line where a tool or a
 * step separates them.
 */
export function partsText(parts: { type: string; text?: string }[]): string {
  let out = '';
  let apart = false;
  for (const part of parts) {
    if (part.type !== 'text') {
      apart = true;
    } else if (part.text) {
      if (apart && out) out += '\n\n';
      out += part.text;
      apart = false;
    }
  }
  return out;
}

export interface UserMetadata {
  /** Only when a skill was used; its instructions never leave the server. */
  skillName?: string;
  attachments?: AttachmentInfo[];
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
  /** Only read when the conversation is created: it then stays in that project for good. */
  projectId?: string;
  /**
   * Apps switched off from the start, at most PLUGINS_MAX ids. Only read when the conversation is
   * created; after that `PUT /conversations/:id/plugins/:pluginId` switches them.
   */
  pluginsOff?: string[];
  /**
   * The skill called for this message (submit only): the id of an own skill, or
   * `<package>:<name>` for one of an installed app, which a comparison refuses.
   */
  skillId?: string;
  /**
   * Ids of the files of this message (submit only), at most ATTACHMENTS_MAX. An edit names those
   * of the edited message that it keeps.
   */
  attachments?: string[];
  /** Edit: id of the sent message that `message` replaces, with everything after it. */
  replaceFrom?: string;
  /**
   * Required with `replaceFrom`: ids of every message the client has after that one, stored or
   * not. When the server holds one that is not listed, nothing is deleted and the answer is
   * 409 CONVERSATION_CHANGED.
   */
  removes?: string[];
  /**
   * With `removes`: the `answerVersion` of every answer in it that used tools, by id. One that is
   * missing or different counts as not seen.
   */
  versions?: Record<string, string>;
  /** With `replaceFrom`: the new message takes over the stored skill copy of the edited one. */
  keepSkill?: boolean;
  /** Regenerate: id of the answer the client shows last. */
  answerId?: string;
  /** With `answerId`: the `answerVersion` of that answer. Required when it used tools. */
  answerVersion?: string;
  /** Regenerate: go on with that answer instead of starting again. */
  continues?: boolean;
  /** Let another model answer when this one fails before it wrote anything (FR-34). */
  fallback?: boolean;
  /**
   * Whether the AI may search the web (FR-35). It is stored in the conversation, which decides
   * when this is left out, and always for approvals and `continues`.
   */
  webSearch?: boolean;
}

/** `POST /chat/approvals`: what the user decided about every call that waits in one answer. */
export interface ApprovalRequestBody {
  conversationId: string;
  messageId: string;
  /** The `answerVersion` of the answer as the user saw it; another one is 409 APPROVAL_GONE. */
  version: string;
  decisions: { toolCallId: string; approved: boolean }[];
}

/** `POST /chat/compare`: the question of a submit, for two different models. */
export type CompareRequestBody = Pick<
  ChatRequestBody,
  'conversationId' | 'isNew' | 'message' | 'projectId' | 'skillId' | 'pluginsOff' | 'attachments'
> & { modelIds: [string, string] };

/**
 * The events of a `POST /chat/compare` stream, one JSON object each. `side` is the place in
 * `modelIds`. Both answers are stored before `done`; without `done` nothing is known.
 */
export type CompareEvent =
  | {
      type: 'start';
      compareId: string;
      sides: [{ messageId: string; modelId: string }, { messageId: string; modelId: string }];
    }
  | { type: 'delta'; side: 0 | 1; text: string }
  | { type: 'end'; side: 0 | 1; status: AssistantMetadata['status']; errorCode?: ErrorCode }
  | { type: 'done' };

export const MESSAGE_MAX = 20_000;
/** Most ids in `ChatRequestBody.removes`, and in `versions`. */
export const REMOVES_MAX = 10_000;
export const TITLE_MAX = 60;
/** Conversation.title is VARCHAR(100); Postgres counts code points. */
const TITLE_DB_MAX = 100;
export const CONTEXT_CHARS_DEFAULT = 24_000;
/** Most messages read in one go: the AI context, and a page opened around a message. */
export const CONVERSATION_LOAD_LIMIT = 500;
/** Messages per page of a conversation (FR-13), and the most a caller may ask for. */
export const MESSAGES_PAGE = 30;
export const MESSAGES_PAGE_MAX = 100;
/** Messages shown before the one a conversation is opened at. */
export const AROUND_BEFORE = 10;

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

/** UTF-16 ranges `[start, end)` of the matching letters in the text beside them. */
export type SearchMatches = [number, number][];

/** One search result; each conversation appears at most once. Dates are ISO 8601 strings. */
export type SearchHit =
  | {
      kind: 'project';
      id: string;
      name: string;
      matches: SearchMatches;
      conversationCount: number;
    }
  | {
      kind: 'title';
      id: string;
      title: string;
      lastMessageAt: string;
      /** Null for a conversation outside every project. */
      project: ProjectRef | null;
      matches: SearchMatches;
    }
  | {
      kind: 'message';
      id: string;
      title: string;
      lastMessageAt: string;
      project: ProjectRef | null;
      messageId: string;
      role: 'user' | 'assistant';
      snippet: string;
      matches: SearchMatches;
    };

export interface SearchPage {
  items: SearchHit[];
  nextCursor: string | null;
}

export const SEARCH_QUERY_MIN = 2;
export const SEARCH_QUERY_MAX = 100;

/**
 * A search query as both sides judge it: null when it is too short or too long. Composed
 * first, so a decomposed accent does not count as a character of its own.
 */
export function cleanSearchQuery(raw: string): string | null {
  const q = raw.replaceAll('\u0000', '').normalize('NFC').trim().replace(/\s+/g, ' ');
  const length = Array.from(q).length;
  return length >= SEARCH_QUERY_MIN && length <= SEARCH_QUERY_MAX ? q : null;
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
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(title))
    .length;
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
