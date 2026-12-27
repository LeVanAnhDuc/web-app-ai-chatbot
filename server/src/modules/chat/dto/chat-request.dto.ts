import {
  Allow,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';
import {
  ATTACHMENTS_MAX,
  cleanText,
  MESSAGE_MAX,
  PLUGIN_SKILL_ID,
  PLUGINS_MAX,
  REMOVES_MAX,
} from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { isAnswerVersion } from '../../../common/validation/answer-version.js';
import { isMessageId } from '../../../common/validation/message-id.js';
import { isUuid } from '../../../common/validation/uuid.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL_ID_MAX = 100;

export const TRIGGERS = ['submit-message', 'regenerate-message'] as const;

export interface ChatMessageInput {
  id: string;
  role: 'user';
  parts: { type: 'text'; text: string }[];
}

/**
 * The user message of a submit: `{ id, role: 'user', parts: [{ type: 'text', text }] }`.
 * Returns the field code, or null. Text is judged after trim (1-20 000 chars).
 */
function messageError(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return 'REQUIRED';
  const m = value as Record<string, unknown>;
  if (!isMessageId(m.id) || m.role !== 'user') return 'REQUIRED';
  if (!Array.isArray(m.parts) || m.parts.length === 0) return 'REQUIRED';
  let text = '';
  for (const part of m.parts as unknown[]) {
    const p = part as { type?: unknown; text?: unknown } | null;
    if (p?.type !== 'text' || typeof p.text !== 'string') return 'REQUIRED';
    text += p.text;
  }
  // A lone surrogate is not valid UTF-8: jsonb refuses it, so it must not become a 500.
  if (!text.isWellFormed()) return 'REQUIRED';
  const trimmed = cleanText(text);
  if (trimmed.length === 0) return 'MESSAGE_EMPTY';
  if (trimmed.length > MESSAGE_MAX) return 'MESSAGE_TOO_LONG';
  return null;
}

/**
 * An edit replaces a stored message by a new one: it needs a conversation that
 * exists, a submit, and a new id (reusing the old one would make a retry delete
 * its own answer).
 */
function replaceFromError(value: unknown, body: object): string | null {
  const { isNew, trigger, message } = body as Partial<ChatRequestDto>;
  return isMessageId(value) &&
    isNew === false &&
    trigger === 'submit-message' &&
    value !== message?.id
    ? null
    : 'REQUIRED';
}

function isVersions(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const entries = Object.entries(value);
  return (
    entries.length <= REMOVES_MAX &&
    entries.every(
      ([id, version]) => isMessageId(id) && isAnswerVersion(version),
    )
  );
}

export function isModelId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MODEL_ID_MAX
  );
}

/** What asking a question takes, with one model or with two. History is never part of it. */
export class TurnRequestDto {
  @FieldRule((value) =>
    typeof value === 'string' && UUID.test(value) ? null : 'REQUIRED',
  )
  conversationId!: string;

  @IsBoolean({ message: 'REQUIRED' })
  isNew!: boolean;

  /** Only a submit carries a message; a regenerate ignores it. */
  @ValidateIf(
    (o: Partial<ChatRequestDto>) => o.trigger !== 'regenerate-message',
  )
  @FieldRule((value) => messageError(value))
  message?: ChatMessageInput;

  /**
   * Only read when the conversation is created, so it is not checked here: a
   * malformed id is then a project that does not exist (404).
   */
  @Allow()
  projectId?: unknown;

  /**
   * Submit only: an own skill, or `<package>:<name>`. A malformed id is simply a
   * skill that does not exist.
   */
  @ValidateIf(
    (o: Partial<ChatRequestDto>) =>
      o.trigger !== 'regenerate-message' && o.skillId !== undefined,
  )
  @FieldRule((value) =>
    typeof value === 'string' &&
    (UUID.test(value) || PLUGIN_SKILL_ID.test(value))
      ? null
      : 'SKILL_NOT_FOUND',
  )
  skillId?: string;

  /** Submit only: the files of the message, uploaded before. */
  @IsOptional()
  @FieldRule((value) =>
    Array.isArray(value) &&
    value.length <= ATTACHMENTS_MAX &&
    value.every(isUuid) &&
    new Set(value).size === value.length
      ? null
      : 'REQUIRED',
  )
  attachments?: string[];

  /**
   * Apps switched off from the start. Only read when the conversation is created;
   * ids that are not the user's are then ignored.
   */
  @IsOptional()
  @FieldRule((value) =>
    Array.isArray(value) && value.length <= PLUGINS_MAX && value.every(isUuid)
      ? null
      : 'REQUIRED',
  )
  pluginsOff?: string[];
}

/** Body of `POST /api/chat` (design 5.3). */
export class ChatRequestDto extends TurnRequestDto {
  @IsString({ message: 'REQUIRED' })
  @FieldRule((value) => (isModelId(value) ? null : 'REQUIRED'))
  modelId!: string;

  @IsIn(TRIGGERS, { message: 'REQUIRED' })
  trigger!: (typeof TRIGGERS)[number];

  /** Edit: the sent message to drop, together with everything after it. */
  @IsOptional()
  @FieldRule(replaceFromError)
  replaceFrom?: string;

  /** Every message the client has after `replaceFrom`: an edit deletes nothing else. */
  @ValidateIf((o: ChatRequestDto) => (o.replaceFrom ?? null) !== null)
  @FieldRule((value) =>
    Array.isArray(value) &&
    value.length <= REMOVES_MAX &&
    value.every(isMessageId)
      ? null
      : 'REQUIRED',
  )
  removes?: string[];

  /** The state in which the client saw the answers of `removes` that used tools. */
  @IsOptional()
  @FieldRule((value) => (isVersions(value) ? null : 'REQUIRED'))
  versions?: Record<string, string>;

  /**
   * Edit: keep the skill copy of the edited message. Never the default: a
   * message typed after an unconfirmed edit names the same `replaceFrom`.
   */
  @IsOptional()
  @IsBoolean({ message: 'REQUIRED' })
  keepSkill?: boolean;

  /** Regenerate: the answer the client shows last. Required when it used tools. */
  @IsOptional()
  @FieldRule((value) => (isMessageId(value) ? null : 'REQUIRED'))
  answerId?: string;

  /** The state in which the client saw it. Required when it used tools. */
  @IsOptional()
  @FieldRule((value) => (isAnswerVersion(value) ? null : 'REQUIRED'))
  answerVersion?: string;

  /** Regenerate: go on with that answer instead of starting again. */
  @IsOptional()
  @IsBoolean({ message: 'REQUIRED' })
  continues?: boolean;

  /** Another model may answer when this one fails before it wrote anything. */
  @IsOptional()
  @IsBoolean({ message: 'REQUIRED' })
  fallback?: boolean;

  /** Stored in the conversation, which decides when it is left out. */
  @IsOptional()
  @IsBoolean({ message: 'REQUIRED' })
  webSearch?: boolean;
}

/** The text of a validated message: trimmed, exactly what was validated. */
export function messageText(message: ChatMessageInput): string {
  return cleanText(message.parts.map((p) => p.text).join(''));
}
