import { getRequestConfig } from 'next-intl/server';

// Single locale, no i18n routing (ADR-0004, NFR-I18N-01): every user-visible
// string lives in messages/vi.json.
export default getRequestConfig(async () => ({
  locale: 'vi',
  messages: (await import('../messages/vi.json')).default,
}));
