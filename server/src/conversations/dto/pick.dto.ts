import { FieldRule } from '../../common/field-rule.js';
import { isMessageId } from '../../common/message-id.js';

/** Body of `POST /api/conversations/:id/compare/:compareId/pick`. */
export class PickDto {
  @FieldRule((value) => (isMessageId(value) ? null : 'REQUIRED'))
  messageId!: string;
}
