'use client';

import { Loader2, Mail } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { emailError, normalizeEmail, passwordError, type FieldErrorCode } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/libs/api';
import { postRegister } from '@/requests/auth';
import { apiErrorKey, errorKey, retryAfterSeconds } from '@/libs/errorMessage';
import { safeNext } from '@/libs/safeNext';
import { AuthField } from '@/components/AuthField';
import { FormAlert } from '@/components/FormAlert';
import { PasswordField } from '@/components/PasswordField';
import { PasswordRules } from './components/PasswordRules';

type Field = 'email' | 'password' | 'confirm';
/** A shared field code, or the two states that have no shared code. */
type FieldState = FieldErrorCode | 'EMAIL_TAKEN' | 'MISMATCH';
type FieldErrors = Partial<Record<Field, FieldState>>;

const RULES_ID = 'register-password-rules';

export function RegisterForm({ next }: { next?: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  function clearError(field: Field) {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  }

  function focusFirstInvalid(found: FieldErrors) {
    const first = (['email', 'password', 'confirm'] as const).find((f) => found[f]);
    const target = { email: emailRef, password: passwordRef, confirm: confirmRef }[
      first ?? 'email'
    ];
    if (first) target.current?.focus();
  }

  function render(state: FieldState | undefined) {
    if (!state) return undefined;
    if (state === 'MISMATCH') return t('auth.register.mismatch');
    if (state === 'EMAIL_TAKEN') {
      return (
        <>
          {t(errorKey('AUTH_EMAIL_TAKEN'))}{' '}
          <Link href="/login" className="font-medium underline underline-offset-2">
            {t('auth.register.emailTakenLink')}
          </Link>
        </>
      );
    }
    return t(errorKey(state));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    const normalized = normalizeEmail(email);
    const found: FieldErrors = {
      email: emailError(normalized) ?? undefined,
      password: passwordError(password, normalized) ?? undefined,
    };
    if (!found.password && confirm !== password) found.confirm = 'MISMATCH';
    setErrors(found);
    setAlert(null);
    if (found.email || found.password || found.confirm) {
      focusFirstInvalid(found);
      return;
    }

    submitting.current = true;
    setPending(true);
    try {
      await postRegister({ email: normalized, password });
      // Stay pending: the page is navigating away.
      router.replace(safeNext(next));
      router.refresh();
    } catch (err) {
      submitting.current = false;
      setPending(false);
      const wait = retryAfterSeconds(err);
      if (wait !== null) {
        setAlert(t('auth.rateLimited', { seconds: wait }));
      } else if (err instanceof ApiError && err.body?.code === 'AUTH_EMAIL_TAKEN') {
        const taken: FieldErrors = { email: 'EMAIL_TAKEN' };
        setErrors(taken);
        focusFirstInvalid(taken);
      } else if (
        err instanceof ApiError &&
        err.body?.code === 'VALIDATION_FAILED' &&
        err.body.fields
      ) {
        const server: FieldErrors = {
          email: err.body.fields.email,
          password: err.body.fields.password,
        };
        setErrors(server);
        focusFirstInvalid(server);
        if (!server.email && !server.password) setAlert(t(apiErrorKey(err)));
      } else {
        setAlert(t(apiErrorKey(err)));
      }
    }
  }

  return (
    <div>
      <h1 className="text-xl font-semibold">{t('auth.register.title')}</h1>
      <p className="text-muted-foreground mt-1.5 mb-6">{t('auth.register.lead')}</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {alert ? <FormAlert title={t('auth.register.errorTitle')}>{alert}</FormAlert> : null}
        <AuthField
          id="register-email"
          label={t('auth.email')}
          icon={Mail}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder={t('auth.emailPlaceholder')}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            clearError('email');
          }}
          error={render(errors.email)}
          inputRef={emailRef}
        />
        <div className="flex flex-col gap-2.5">
          <PasswordField
            id="register-password"
            label={t('auth.password')}
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              clearError('password');
            }}
            error={render(errors.password)}
            describedBy={RULES_ID}
            inputRef={passwordRef}
          />
          <PasswordRules id={RULES_ID} password={password} email={normalizeEmail(email)} />
        </div>
        <PasswordField
          id="register-confirm"
          label={t('auth.register.confirmPassword')}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            clearError('confirm');
          }}
          onBlur={() => {
            // Mockup v5 screen 10: the mismatch shows as soon as the field is left.
            if (confirm.length > 0 && confirm !== password) {
              setErrors((prev) => ({ ...prev, confirm: 'MISMATCH' }));
            }
          }}
          error={render(errors.confirm)}
          inputRef={confirmRef}
        />
        <Button type="submit" size="lg" disabled={pending} aria-busy={pending}>
          {pending ? (
            <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          ) : null}
          {pending ? t('auth.register.submitting') : t('auth.register.submit')}
        </Button>
      </form>
      <p className="text-muted-foreground mt-6 text-center text-sm">
        {t('auth.register.switchPrompt')}{' '}
        <Link
          href="/login"
          className="text-primary focus-visible:outline-ring inline-flex min-h-11 items-center font-medium underline underline-offset-4 focus-visible:outline-2"
        >
          {t('auth.register.switchLink')}
        </Link>
      </p>
    </div>
  );
}
