import type { ApprovalRequestBody } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { isAnswerVersion } from '../../../common/validation/answer-version.js';
import { isMessageId } from '../../../common/validation/message-id.js';
import { isUuid } from '../../../common/validation/uuid.js';
import { TOOL_CALLS } from '../tool-calls.js';

function isDecision(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const { toolCallId, approved } = value as Record<string, unknown>;
  return typeof toolCallId === 'string' && typeof approved === 'boolean';
}

/**
 * Body of `POST /api/chat/approvals`. Ids and yes or no only: what is run comes from
 * the stored answer (ADR-0019). Whether the decisions fit it is checked there.
 */
export class ApprovalRequestDto implements ApprovalRequestBody {
  @FieldRule((value) => (isUuid(value) ? null : 'REQUIRED'))
  conversationId!: string;

  @FieldRule((value) => (isMessageId(value) ? null : 'REQUIRED'))
  messageId!: string;

  @FieldRule((value) => (isAnswerVersion(value) ? null : 'REQUIRED'))
  version!: string;

  @FieldRule((value) =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= TOOL_CALLS &&
    value.every(isDecision)
      ? null
      : 'REQUIRED',
  )
  decisions!: ApprovalRequestBody['decisions'];
}
