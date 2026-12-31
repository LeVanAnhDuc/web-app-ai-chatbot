import { FieldRule } from '../../../common/validation/field-rule.js';

/** Body of `PUT /api/admin/models/:modelId`. */
export class ModelSwitchDto {
  @FieldRule((value) => (typeof value === 'boolean' ? null : 'REQUIRED'))
  enabled!: boolean;
}
