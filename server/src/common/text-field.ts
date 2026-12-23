import { Transform } from 'class-transformer';
import { cleanText, codePointLength } from '@ai-chatbot/shared';
import type { FieldErrorCode } from '@ai-chatbot/shared';
import { FieldRule } from './field-rule.js';

/**
 * Free text of a request body: cleaned (`cleanText`) before it is judged, so what
 * is validated is exactly what is stored. `max` counts code points.
 */
export function TextField(opts: {
  max: number;
  allowEmpty?: boolean;
  tooLong?: FieldErrorCode;
}) {
  const transform = Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanText(value) : value,
  );
  const rule = FieldRule((value) => {
    if (typeof value !== 'string') return 'REQUIRED';
    // A lone surrogate is not valid UTF-8; Postgres would refuse it with a 500.
    if (!value.isWellFormed()) return 'REQUIRED';
    if (value.length === 0 && !opts.allowEmpty) return 'REQUIRED';
    return codePointLength(value) > opts.max
      ? (opts.tooLong ?? 'TEXT_TOO_LONG')
      : null;
  });
  return (target: object, propertyName: string): void => {
    transform(target, propertyName);
    rule(target, propertyName);
  };
}
