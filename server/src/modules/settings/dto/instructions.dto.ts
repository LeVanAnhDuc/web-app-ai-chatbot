import { INSTRUCTIONS_MAX } from '@ai-chatbot/shared';
import { TextField } from '../../../common/validation/text-field.js';

/** Body of `PUT /api/settings/instructions`; '' clears them. */
export class InstructionsDto {
  @TextField({ max: INSTRUCTIONS_MAX, allowEmpty: true })
  instructions!: string;
}
