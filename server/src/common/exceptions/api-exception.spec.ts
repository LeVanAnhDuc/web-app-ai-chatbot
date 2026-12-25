import { describe, it, expect } from 'vitest';
import type { ValidationError } from '@nestjs/common';
import { validationExceptionFactory } from './api-exception.js';

function error(
  property: string,
  constraints: Record<string, string>,
): ValidationError {
  return { property, constraints } as ValidationError;
}

describe('validationExceptionFactory', () => {
  it('keys field errors by the failing property', () => {
    const ex = validationExceptionFactory([
      error('modelId', { isIn: 'MODEL_UNAVAILABLE' }),
    ]);
    expect(ex.getStatus()).toBe(400);
    expect(ex.getResponse()).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { modelId: 'MODEL_UNAVAILABLE' },
    });
  });

  it('falls back to REQUIRED for a message that is not a FieldErrorCode', () => {
    const ex = validationExceptionFactory([
      error('email', { isString: 'email must be a string' }),
    ]);
    expect(ex.getResponse()).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { email: 'REQUIRED' },
    });
  });
});
