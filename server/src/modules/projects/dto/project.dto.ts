import { IsBoolean, ValidateIf } from 'class-validator';
import {
  DOCUMENT_NAME_MAX,
  DOCUMENTS_CHARS_MAX,
  INSTRUCTIONS_MAX,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
} from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { TextField } from '../../../common/validation/text-field.js';

/** Only an absent field is skipped: `null` is still judged. */
const IfSent = () => (target: object, key: string) =>
  ValidateIf((o: Record<string, unknown>) => o[key] !== undefined)(target, key);

/** Body of `POST /api/projects`. */
export class CreateProjectDto {
  @TextField({ max: PROJECT_NAME_MAX })
  name!: string;

  @IfSent()
  @TextField({ max: PROJECT_DESCRIPTION_MAX, allowEmpty: true })
  description?: string;
}

/** Body of `PATCH /api/projects/:id`: any subset of the fields. */
export class UpdateProjectDto {
  @IfSent()
  @TextField({ max: PROJECT_NAME_MAX })
  name?: string;

  @IfSent()
  @TextField({ max: PROJECT_DESCRIPTION_MAX, allowEmpty: true })
  description?: string;

  @IfSent()
  @TextField({ max: INSTRUCTIONS_MAX, allowEmpty: true })
  instructions?: string;

  @IfSent()
  @IsBoolean({ message: 'REQUIRED' })
  useAccountInstructions?: boolean;

  /** `null` clears it. Whether the model is offered is checked by the service. */
  @IfSent()
  @FieldRule((value) =>
    value === null || typeof value === 'string' ? null : 'MODEL_UNAVAILABLE',
  )
  defaultModelId?: string | null;
}

/** Body of `POST /api/projects/:id/documents`. */
export class CreateDocumentDto {
  @TextField({ max: DOCUMENT_NAME_MAX })
  name!: string;

  @TextField({ max: DOCUMENTS_CHARS_MAX, tooLong: 'DOCUMENTS_TOO_LONG' })
  content!: string;
}
