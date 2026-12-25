import { IsOptional } from 'class-validator';
import { LIST_MAX, cleanSearchQuery } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { decodeSearchCursor } from '../search-cursor.js';

/** Query of `GET /api/search`; every value arrives as a string. */
export class SearchQueryDto {
  @FieldRule((value) =>
    typeof value === 'string' &&
    value.isWellFormed() &&
    cleanSearchQuery(value) !== null
      ? null
      : 'REQUIRED',
  )
  q!: string;

  @IsOptional()
  @FieldRule((value) =>
    typeof value === 'string' && decodeSearchCursor(value) !== null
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
