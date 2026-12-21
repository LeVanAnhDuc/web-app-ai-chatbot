'use client';

import { Circle, CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { checkPassword } from '@ai-chatbot/shared';

interface PasswordRulesProps {
  id: string;
  password: string;
  email: string;
}

/** Live checklist driven by the shared password rules (same checks as the server). */
export function PasswordRules({ id, password, email }: PasswordRulesProps) {
  const t = useTranslations('auth.register');
  const checks = checkPassword(password, email);
  const typed = password.length > 0;
  const rules = [
    { key: 'ruleLength', ok: typed && checks.minLength },
    { key: 'ruleLetterDigit', ok: typed && checks.letterAndDigit },
    { key: 'ruleNotEmail', ok: typed && checks.notEmail },
  ] as const;
  return (
    <ul id={id} aria-label={t('rulesLabel')} className="flex flex-col gap-1">
      {rules.map(({ key, ok }) => (
        <li
          key={key}
          data-ok={ok}
          className={`flex items-center gap-2 text-sm ${ok ? 'text-primary' : 'text-muted-foreground'}`}
        >
          {ok ? (
            <CircleCheck aria-hidden="true" className="size-4 flex-none" />
          ) : (
            <Circle aria-hidden="true" className="size-4 flex-none" />
          )}
          <span>{t(key)}</span>
          <span className="sr-only">{ok ? t('ruleMet') : t('ruleUnmet')}</span>
        </li>
      ))}
    </ul>
  );
}
