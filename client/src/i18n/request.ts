import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { LOCALE_COOKIE, asLocale } from '@/libs/locale';

/** The language is a cookie, not a part of the address (ADR-0029). */
export default getRequestConfig(async () => {
  const locale = asLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { locale, messages: (await import(`@/locales/${locale}/index.ts`)).default };
});
