import { IsOptional } from 'class-validator';
import { MESSAGES_PAGE_MAX } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { isMessageId } from '../../../common/validation/message-id.js';
import { decodeMessageCursor } from '../message-cursor.js';

/** Query of `GET /api/conversations/:id`. */
export class ReadQueryDto {
  /** Message id to open the conversation at. */
  @IsOptional()
  @FieldRule((value) => (isMessageId(value) ? null : 'REQUIRED'))
  around?: string;
}

/** Query of `GET /api/conversations/:id/messages`; both values arrive as strings. */
export class MessagesQueryDto {
  @IsOptional()
  @FieldRule((value) =>
    typeof value === 'string' && decodeMessageCursor(value) !== null
      ? null
      : 'REQUIRED',
  )
  cursor?: string;

  @IsOptional()
  @FieldRule((value) => {
    if (typeof value !== 'string' || !/^\d{1,4}$/.test(value))
      return 'REQUIRED';
    const n = Number(value);
    return n >= 1 && n <= MESSAGES_PAGE_MAX ? null : 'REQUIRED';
  })
  limit?: string;
}
