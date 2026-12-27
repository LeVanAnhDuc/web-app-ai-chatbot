import { writeCookie } from './cookie';

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = 'theme';

/** The background of the page in each (MASTER), for the bars of a phone's browser. */
export const THEME_COLORS = { light: '#f5f6f8', dark: '#14171c' };

export const asTheme = (value: unknown): Theme =>
  THEMES.find((theme) => theme === value) ?? 'system';

/**
 * A cookie, so that the server already draws the right colours (no flash), and per browser: a
 * phone may be dark while the office computer is not.
 */
export function setTheme(theme: Theme): void {
  writeCookie(THEME_COOKIE, theme);
  document.documentElement.dataset.theme = theme;
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = THEME_COLORS[isDark ? 'dark' : 'light'];
  }
}
