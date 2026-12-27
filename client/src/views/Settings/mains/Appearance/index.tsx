'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ChoiceCards } from '@/components/ChoiceCards';
import { useTheme } from '@/hooks/useTheme';

/** How the app looks in this browser. Takes effect at once, there is nothing to save. */
export function Appearance() {
  const t = useTranslations('settings');
  const [theme, setTheme] = useTheme();
  return (
    <div className="flex max-w-[760px] flex-col gap-8">
      <ChoiceCards
        legend={t('theme')}
        hint={t('themeHint')}
        value={theme}
        onChange={setTheme}
        choices={[
          { value: 'light', label: t('themeLight'), Icon: Sun },
          { value: 'dark', label: t('themeDark'), Icon: Moon },
          { value: 'system', label: t('themeSystem'), hint: t('themeSystemHint'), Icon: Monitor },
        ]}
      />
    </div>
  );
}
