import { Transform } from 'class-transformer';
import { registerDecorator } from 'class-validator';
import type { ValidationOptions } from 'class-validator';
import {
  emailError,
  normalizeEmail,
  passwordError,
  PASSWORD_MAX,
} from '@ai-chatbot/shared';

/**
 * Passes when `check` returns no error code; otherwise the code itself is the
 * constraint message, which `validationExceptionFactory` reads as the field code.
 */
function FieldRule(
  check: (value: string, object: object) => string | null,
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
          return (
            typeof value === 'string' && check(value, args!.object) === null
          );
        },
        defaultMessage(args): string {
          const value = args?.value;
          return (
            (typeof value === 'string' && args
              ? check(value, args.object)
              : null) ?? 'REQUIRED'
          );
        },
      },
    });
  };
}

/** Cheap length gate first, so a huge password never reaches argon2. */
function loginPasswordError(password: string): string | null {
  if (password.length === 0) return 'REQUIRED';
  if (password.length > PASSWORD_MAX) return 'PASSWORD_TOO_LONG';
  return null;
}

const toNormalizedEmail = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? normalizeEmail(value) : value;

/** Register: full email + password rules (FR-01). */
export class RegisterDto {
  @Transform(toNormalizedEmail)
  @FieldRule((email) => emailError(email))
  email!: string;

  @FieldRule((password, object) =>
    passwordError(password, (object as RegisterDto).email ?? ''),
  )
  password!: string;
}

/**
 * Login: the email is normalized and checked, but the password is only
 * required and capped at 128 chars, so tightened rules never lock anyone out.
 */
export class LoginDto {
  @Transform(toNormalizedEmail)
  @FieldRule((email) => emailError(email))
  email!: string;

  @FieldRule((password) => loginPasswordError(password))
  password!: string;
}
