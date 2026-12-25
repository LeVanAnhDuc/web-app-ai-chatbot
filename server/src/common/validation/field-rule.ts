import { registerDecorator } from 'class-validator';
import type { ValidationOptions } from 'class-validator';

/**
 * Passes when `check` returns no error code; otherwise the code itself is the
 * constraint message, which `validationExceptionFactory` reads as the field code.
 * `check` receives the raw property value, whatever its type.
 */
export function FieldRule(
  check: (value: unknown, object: object) => string | null,
  options?: ValidationOptions,
) {
  return (target: object, propertyName: string): void => {
    registerDecorator({
      name: 'fieldRule',
      target: target.constructor,
      propertyName,
      options,
      validator: {
        validate(value: unknown, args): boolean {
          return check(value, args!.object) === null;
        },
        defaultMessage(args): string {
          return (args ? check(args.value, args.object) : null) ?? 'REQUIRED';
        },
      },
    });
  };
}
