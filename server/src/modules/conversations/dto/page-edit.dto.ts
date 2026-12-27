import { PAGE_CODE_MAX } from '@ai-chatbot/shared';
import type { NewPageEdit } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { isMessageId } from '../../../common/validation/message-id.js';

const KEY_MAX = 1_000;

/** Text that Postgres can store. */
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.isWellFormed() && !value.includes('\0');

/** Body of `POST /api/conversations/:id/page-edits`. */
export class PageEditDto implements NewPageEdit {
  @FieldRule((value) => (isMessageId(value) ? null : 'REQUIRED'))
  messageId!: string;

  @FieldRule((value) => (isMessageId(value) ? null : 'REQUIRED'))
  after!: string;

  @FieldRule((value) =>
    isText(value) && value.length > 0 && value.length <= KEY_MAX
      ? null
      : 'REQUIRED',
  )
  key!: string;

  @FieldRule((value) => {
    if (!isText(value) || value.trim() === '') return 'REQUIRED';
    return value.length > PAGE_CODE_MAX ? 'TEXT_TOO_LONG' : null;
  })
  code!: string;
}
