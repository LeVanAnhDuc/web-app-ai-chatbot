'use client';

import { Loader2, Mail } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { normalizeEmail, type FieldErrorCode } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { ApiError, apiFetch } from '@/lib/api';
import { apiErrorKey, errorKey, retryAfterSeconds } from '@/lib/error-message';
import { safeNext } from '@/lib/safe-next';
import { AuthField } from './auth-field';
import { FormAlert } from './form-alert';
import { PasswordField } from './password-field';

type FieldErrors = Partial<Record<'email' | 'password', FieldErrorCode>>;

export function LoginForm({ next }: { next?: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    // Login only needs non-empty fields: old passwords must never lock anyone out.
    const errors: FieldErrors = {};
    if (normalizeEmail(email).length === 0) errors.email = 'REQUIRED';
    if (password.length === 0) errors.password = 'REQUIRED';
    setFieldErrors(errors);
    setAlert(null);
    if (errors.email || errors.password) {
      (errors.email ? emailRef : passwordRef).current?.focus();
      return;
    }

    submitting.current = true;
    setPending(true);
    try {
      await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: normalizeEmail(email), password }),
      });
      // Stay pending: the page is navigating away.
      router.replace(safeNext(next));
      router.refresh();
    } catch (err) {
      submitting.current = false;
      setPending(false);
      const wait = retryAfterSeconds(err);
      if (wait !== null) {
        setAlert(t('auth.rateLimited', { seconds: wait }));
      } else if (err instanceof ApiError && err.body?.code === 'AUTH_INVALID_CREDENTIALS') {
        setAlert(t('auth.login.invalidCredentials'));
        setPassword('');
        // Focus after the emptied value has rendered.
        queueMicrotask(() => passwordRef.current?.focus());
      } else {
        setAlert(t(apiErrorKey(err)));
      }
    }
  }

  return (
    <div>
      <h1 className="text-xl font-semibold">{t('auth.login.title')}</h1>
      <p className="text-muted-foreground mt-1.5 mb-6">{t('auth.login.lead')}</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {alert ? <FormAlert title={t('auth.login.errorTitle')}>{alert}</FormAlert> : null}
        <AuthField
          id="login-email"
          label={t('auth.email')}
          icon={Mail}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder={t('auth.emailPlaceholder')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email ? t(errorKey(fieldErrors.email)) : undefined}
          inputRef={emailRef}
        />
        <PasswordField
          id="login-password"
          label={t('auth.password')}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password ? t(errorKey(fieldErrors.password)) : undefined}
          inputRef={passwordRef}
        />
        <Button type="submit" size="lg" disabled={pending} aria-busy={pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending ? t('auth.login.submitting') : t('auth.login.submit')}
        </Button>
      </form>
      <p className="text-muted-foreground mt-6 text-center text-sm">
        {t('auth.login.switchPrompt')}{' '}
        <Link
          href="/register"
          className="text-primary focus-visible:outline-ring inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline focus-visible:outline-2"
        >
          {t('auth.login.switchLink')}
        </Link>
      </p>
    </div>
  );
}
