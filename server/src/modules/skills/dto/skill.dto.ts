import { ValidateIf } from 'class-validator';
import {
  SKILL_DESCRIPTION_MAX,
  SKILL_INSTRUCTIONS_MAX,
  SKILL_NAME,
} from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { TextField } from '../../../common/validation/text-field.js';

function nameError(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return 'REQUIRED';
  return SKILL_NAME.test(value) ? null : 'NAME_INVALID';
}

/** Body of `POST /api/skills`. */
export class CreateSkillDto {
  @FieldRule(nameError)
  name!: string;

  @TextField({ max: SKILL_DESCRIPTION_MAX })
  description!: string;

  @TextField({ max: SKILL_INSTRUCTIONS_MAX })
  instructions!: string;
}

/** Only an absent field is skipped: `null` is still judged (and refused). */
const IfSent = (key: keyof UpdateSkillDto) =>
  ValidateIf((o: UpdateSkillDto) => o[key] !== undefined);

/** Body of `PATCH /api/skills/:id`: any subset of the fields. */
export class UpdateSkillDto {
  @IfSent('name')
  @FieldRule(nameError)
  name?: string;

  @IfSent('description')
  @TextField({ max: SKILL_DESCRIPTION_MAX })
  description?: string;

  @IfSent('instructions')
  @TextField({ max: SKILL_INSTRUCTIONS_MAX })
  instructions?: string;
}
