'use client';

import { Languages } from 'lucide-react';
import { useLocale } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useSwitchLocale } from '@/hooks/useSwitchLocale';
import { LOCALES, LOCALE_NAMES } from '@/libs/locale';

/** The other language, by its own name: whoever needs it can read it. */
export function LanguageLink() {
  const current = useLocale();
  const switchTo = useSwitchLocale();
  return LOCALES.filter((locale) => locale !== current).map((locale) => (
    <Button
      key={locale}
      type="button"
      variant="ghost"
      lang={locale}
      onClick={() => switchTo(locale)}
      className="text-muted-foreground"
    >
      <Languages aria-hidden="true" />
      {LOCALE_NAMES[locale]}
    </Button>
  ));
}
