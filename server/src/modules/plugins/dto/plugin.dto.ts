import { FieldRule } from '../../../common/validation/field-rule.js';

/** Body of `POST /api/plugins`. */
export class InstallPluginDto {
  @FieldRule((value) =>
    typeof value === 'string' && value !== '' ? null : 'REQUIRED',
  )
  catalogId!: string;
}

/** Body of `PATCH /api/plugins/:id`. */
export class UpdatePluginDto {
  @FieldRule((value) => (typeof value === 'boolean' ? null : 'REQUIRED'))
  enabled!: boolean;
}
