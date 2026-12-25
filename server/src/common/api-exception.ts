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

/** Also for what exists but is not the caller's to know about. */
export function notFound(): ApiException {
  return new ApiException(404, { code: 'NOT_FOUND' });
}

/**
 * ValidationPipe `exceptionFactory`: DTO decorators carry a FieldErrorCode as
 * their `message`, so the first failing constraint's message is the field code.
 * Fields are keyed by the failing DTO property.
 */
export function validationExceptionFactory(
  errors: ValidationError[],
): ApiException {
  const fields: NonNullable<ApiErrorBody['fields']> = {};
  for (const error of errors) {
    const message = Object.values(error.constraints ?? {})[0];
    fields[error.property] = (FIELD_ERROR_CODES as readonly string[]).includes(
      message ?? '',
    )
      ? (message as FieldErrorCode)
      : 'REQUIRED';
  }
  return new ApiException(400, { code: 'VALIDATION_FAILED', fields });
}
