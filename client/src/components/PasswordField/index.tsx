'use client';

import { Eye, EyeOff, Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ComponentProps } from 'react';
import { AuthField } from '@/components/AuthField';

type PasswordFieldProps = Omit<ComponentProps<typeof AuthField>, 'icon' | 'trailing' | 'type'>;

/** Password input with a show/hide toggle (44px hit area, aria-label flips with state). */
export function PasswordField(props: PasswordFieldProps) {
  const t = useTranslations('auth');
  const [visible, setVisible] = useState(false);
  return (
    <AuthField
      placeholder={t('passwordPlaceholder')}
      {...props}
      icon={Lock}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          aria-label={visible ? t('hidePassword') : t('showPassword')}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
          className="text-muted-foreground hover:text-foreground focus-visible:outline-ring absolute top-1/2 right-0.5 flex size-11 -translate-y-1/2 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          {visible ? (
            <EyeOff aria-hidden="true" className="size-[18px]" />
          ) : (
            <Eye aria-hidden="true" className="size-[18px]" />
          )}
        </button>
      }
    />
  );
}
