import { useLocale } from 'next-intl';
import english from '@/locales/en/packages.json';

// A Map: a tool of an app the user added may be called `constructor`.
const translations = new Map(Object.entries(english));
const inEnglish = (text: string) => translations.get(text) ?? text;
const asWritten = (text: string) => text;

/**
 * What the built-in apps say about themselves. The server sends it, and keeps it with old
 * answers, in Vietnamese; here it is looked up by that text. Words of an app that the user
 * added have no translation and stay as they are.
 */
export const usePackageText = () => (useLocale() === 'en' ? inEnglish : asWritten);
