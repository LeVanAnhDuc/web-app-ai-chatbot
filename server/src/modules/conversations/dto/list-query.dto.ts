import { Allow, IsOptional } from 'class-validator';
import { LIST_MAX } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { decodeCursor } from '../cursor.js';

/** Query of a list paged by cursor; both values arrive as strings. */
export class ListQueryDto {
  @IsOptional()
  @FieldRule((value) =>
    typeof value === 'string' && decodeCursor(value) !== null
      ? null
      : 'REQUIRED',
  )
  cursor?: string;

  @IsOptional()
  @FieldRule((value) => {
    if (typeof value !== 'string' || !/^\d{1,4}$/.test(value))
      return 'REQUIRED';
    const n = Number(value);
    return n >= 1 && n <= LIST_MAX ? null : 'REQUIRED';
  })
  limit?: string;
}

/** Query of `GET /api/conversations`. */
export class ConversationsQueryDto extends ListQueryDto {
  /** Not checked here: a malformed id is a project that does not exist (404). */
  @Allow()
  projectId?: unknown;
}
