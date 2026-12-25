import { FieldRule } from '../../../common/validation/field-rule.js';

const isTextOrAbsent = (value: unknown) =>
  value === undefined || typeof value === 'string' ? null : 'REQUIRED';

/** Body of `POST /api/plugins/oauth/callback`: what the app put in the url. */
export class AuthCallbackDto {
  @FieldRule((value) =>
    typeof value === 'string' && value !== '' ? null : 'REQUIRED',
  )
  state!: string;

  @FieldRule(isTextOrAbsent)
  code?: string;

  @FieldRule(isTextOrAbsent)
  iss?: string;

  @FieldRule(isTextOrAbsent)
  error?: string;
}
