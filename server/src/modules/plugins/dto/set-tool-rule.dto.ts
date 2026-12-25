import type { ToolRule } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';

const RULES: readonly unknown[] = ['auto', 'ask', 'block'] satisfies ToolRule[];

/** Body of `PUT /api/plugins/:id/tools/:name`. */
export class SetToolRuleDto {
  @FieldRule((value) => (RULES.includes(value) ? null : 'REQUIRED'))
  rule!: ToolRule;
}
