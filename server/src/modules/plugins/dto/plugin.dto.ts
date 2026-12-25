import { Transform } from 'class-transformer';
import { ValidateIf } from 'class-validator';
import { CUSTOM_NAME_MAX } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import { TextField } from '../../../common/validation/text-field.js';
import { parseCustomUrl } from '../custom-url.js';

const isCustom = ({ name, url }: Partial<InstallPluginDto>) =>
  name !== undefined || url !== undefined;

/** Body of `POST /api/plugins`: `catalogId`, or `name` and `url`, never both. */
export class InstallPluginDto {
  @FieldRule((value, body) => {
    const isRight = isCustom(body)
      ? value === undefined
      : typeof value === 'string' && value !== '';
    return isRight ? null : 'REQUIRED';
  })
  catalogId?: string;

  @ValidateIf(isCustom)
  @TextField({ max: CUSTOM_NAME_MAX, tooLong: 'NAME_INVALID' })
  name?: string;

  /** Normalised before it is judged, so that is what is stored. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (parseCustomUrl(value) ?? value) : value,
  )
  @ValidateIf(isCustom)
  @FieldRule((value) => {
    if (typeof value !== 'string' || value.trim() === '') return 'REQUIRED';
    return parseCustomUrl(value) === null ? 'URL_INVALID' : null;
  })
  url?: string;
}

/** Body of `PATCH /api/plugins/:id`. */
export class UpdatePluginDto {
  @FieldRule((value) => (typeof value === 'boolean' ? null : 'REQUIRED'))
  enabled!: boolean;
}
