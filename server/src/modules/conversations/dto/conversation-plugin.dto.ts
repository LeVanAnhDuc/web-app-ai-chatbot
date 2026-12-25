import { FieldRule } from '../../../common/validation/field-rule.js';

/** Body of `PUT /api/conversations/:id/plugins/:pluginId`. */
export class ConversationPluginDto {
  @FieldRule((value) => (typeof value === 'boolean' ? null : 'REQUIRED'))
  enabled!: boolean;
}
