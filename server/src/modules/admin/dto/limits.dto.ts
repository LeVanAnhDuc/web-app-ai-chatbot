import { LIMIT_TOKENS_MAX } from '@ai-chatbot/shared';
import type { FieldErrorCode } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';
import type { LimitChange } from '../../usage/usage.service.js';

/** A whole number from 0 to LIMIT_TOKENS_MAX, or null for no limit. */
function isLimit(value: unknown): value is number | null {
  return (
    value === null ||
    (Number.isInteger(value) &&
      (value as number) >= 0 &&
      (value as number) <= LIMIT_TOKENS_MAX)
  );
}

function limitsError(value: unknown): FieldErrorCode | null {
  if (!Array.isArray(value)) return 'REQUIRED';
  const seen = new Set<string>();
  for (const entry of value as unknown[]) {
    const { modelId, dailyTokens } = (entry ?? {}) as Record<string, unknown>;
    if (typeof modelId !== 'string') return 'MODEL_UNAVAILABLE';
    // Twice the same model: nobody could say which of the two counts.
    if (!isLimit(dailyTokens) || seen.has(modelId)) return 'LIMIT_INVALID';
    seen.add(modelId);
  }
  return null;
}

/**
 * Body of `PUT /api/admin/limits` and `PUT /api/admin/users/:id/limits`. Whether
 * the models exist is checked by the service.
 */
export class LimitsDto {
  @FieldRule(limitsError)
  limits!: LimitChange[];
}

const LimitField = () =>
  FieldRule((value) => (isLimit(value) ? null : 'LIMIT_INVALID'));

/** Body of `PUT /api/admin/provider-limits/:modelId`. */
export class ProviderLimitDto {
  @LimitField()
  requestsPerDay!: number | null;

  @LimitField()
  tokensPerDay!: number | null;
}
