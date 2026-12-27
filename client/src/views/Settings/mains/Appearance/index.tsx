'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ChoiceCards } from '@/components/ChoiceCards';
import { useSwitchLocale } from '@/hooks/useSwitchLocale';
import { useTheme } from '@/hooks/useTheme';
import { LOCALES, LOCALE_NAMES, asLocale } from '@/libs/locale';

/** How the app looks in this browser. Takes effect at once, there is nothing to save. */
export function Appearance() {
  const t = useTranslations('settings');
  const [theme, setTheme] = useTheme();
  const locale = asLocale(useLocale());
  const switchLocale = useSwitchLocale();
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
      <ChoiceCards
        legend={t('language')}
        hint={t('languageHint')}
        value={locale}
        onChange={switchLocale}
        choices={LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value], lang: value }))}
      />
    </div>
  );
}
