import { IsBoolean, IsIn, IsString, ValidateIf } from 'class-validator';
import { cleanText, MESSAGE_MAX } from '@ai-chatbot/shared';
import { FieldRule } from '../common/field-rule.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_ID_MAX = 128;
const MODEL_ID_MAX = 100;

const NUL = '\u0000';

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
  if (typeof m.id !== 'string' || m.id.length === 0) return 'REQUIRED';
  if (m.id.length > MESSAGE_ID_MAX || m.role !== 'user') return 'REQUIRED';
  // Postgres rejects NUL in text: refuse it here, never let it reach the DB.
  // A lone surrogate is not valid UTF-8: jsonb refuses it, so it must not become a 500.
  if (m.id.includes(NUL) || !m.id.isWellFormed()) return 'REQUIRED';
  if (!Array.isArray(m.parts) || m.parts.length === 0) return 'REQUIRED';
  let text = '';
  for (const part of m.parts as unknown[]) {
    const p = part as { type?: unknown; text?: unknown } | null;
    if (p?.type !== 'text' || typeof p.text !== 'string') return 'REQUIRED';
    text += p.text;
  }
  if (!text.isWellFormed()) return 'REQUIRED';
  const trimmed = cleanText(text);
  if (trimmed.length === 0) return 'MESSAGE_EMPTY';
  if (trimmed.length > MESSAGE_MAX) return 'MESSAGE_TOO_LONG';
  return null;
}

/** Body of `POST /api/chat` (design 5.3). History is never part of it. */
export class ChatRequestDto {
  @FieldRule((value) =>
    typeof value === 'string' && UUID.test(value) ? null : 'REQUIRED',
  )
  conversationId!: string;

  @IsBoolean({ message: 'REQUIRED' })
  isNew!: boolean;

  @IsString({ message: 'REQUIRED' })
  @FieldRule((value) =>
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MODEL_ID_MAX
      ? null
      : 'REQUIRED',
  )
  modelId!: string;

  @IsIn(TRIGGERS, { message: 'REQUIRED' })
  trigger!: (typeof TRIGGERS)[number];

  /** Only a submit carries a message; a regenerate ignores it. */
  @ValidateIf((o: ChatRequestDto) => o.trigger !== 'regenerate-message')
  @FieldRule((value) => messageError(value))
  message?: ChatMessageInput;

  /** Submit only. A malformed id is simply a skill that does not exist. */
  @ValidateIf(
    (o: ChatRequestDto) =>
      o.trigger !== 'regenerate-message' && o.skillId !== undefined,
  )
  @FieldRule((value) =>
    typeof value === 'string' && UUID.test(value) ? null : 'SKILL_NOT_FOUND',
  )
  skillId?: string;
}

/** The text of a validated message: trimmed, exactly what was validated. */
export function messageText(message: ChatMessageInput): string {
  return cleanText(message.parts.map((p) => p.text).join(''));
}
