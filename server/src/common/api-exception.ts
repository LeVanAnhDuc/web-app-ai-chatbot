import { HttpException } from '@nestjs/common';
import type { ValidationError } from '@nestjs/common';
import { FIELD_ERROR_CODES } from '@ai-chatbot/shared';
import type { ApiErrorBody, FieldErrorCode } from '@ai-chatbot/shared';

/** Throw this for every expected API error - the body is the whole contract. */
export class ApiException extends HttpException {
  constructor(status: number, body: ApiErrorBody) {
    super(body, status);
  }
}

const FIELD_NAMES = ['email', 'password'] as const;

/**
 * ValidationPipe `exceptionFactory`: DTO decorators carry a FieldErrorCode as
 * their `message`, so the first failing constraint's message is the field code.
 */
export function validationExceptionFactory(
  errors: ValidationError[],
): ApiException {
  const fields: NonNullable<ApiErrorBody['fields']> = {};
  for (const error of errors) {
    const name = FIELD_NAMES.find((n) => n === error.property);
    if (!name) continue;
    const message = Object.values(error.constraints ?? {})[0];
    fields[name] = (FIELD_ERROR_CODES as readonly string[]).includes(
      message ?? '',
    )
      ? (message as FieldErrorCode)
      : 'REQUIRED';
  }
  return new ApiException(400, { code: 'VALIDATION_FAILED', fields });
}
