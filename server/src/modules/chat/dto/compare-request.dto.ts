import { FieldRule } from '../../../common/validation/field-rule.js';
import { isModelId, TurnRequestDto } from './chat-request.dto.js';

/**
 * Body of `POST /api/chat/compare`: a new question for two different models. An
 * edit or a regenerate always asks one, so neither can be expressed here.
 */
export class CompareRequestDto extends TurnRequestDto {
  @FieldRule((value) =>
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(isModelId) &&
    value[0] !== value[1]
      ? null
      : 'REQUIRED',
  )
  modelIds!: [string, string];
}
