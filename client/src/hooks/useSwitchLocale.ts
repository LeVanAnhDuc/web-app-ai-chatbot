import { useRouter } from 'next/navigation';
import { writeCookie } from '@/libs/cookie';
import { LOCALE_COOKIE, type Locale } from '@/libs/locale';

/** The server renders again in the new language; what was typed or loaded stays. */
export function useSwitchLocale(): (locale: Locale) => void {
  const router = useRouter();
  return (locale) => {
    writeCookie(LOCALE_COOKIE, locale);
    router.refresh();
  };
}
