export const LOCALES = ['vi', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = 'locale';

/** Each language in its own words, so that everyone finds theirs. */
export const LOCALE_NAMES: Record<Locale, string> = { vi: 'Tiếng Việt', en: 'English' };

export const asLocale = (value: unknown): Locale =>
  LOCALES.find((locale) => locale === value) ?? 'vi';
