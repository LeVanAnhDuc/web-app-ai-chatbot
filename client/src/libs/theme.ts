import { writeCookie } from './cookie';

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = 'theme';

export const asTheme = (value: unknown): Theme =>
  THEMES.find((theme) => theme === value) ?? 'system';

/**
 * A cookie, so that the server already draws the right colours (no flash), and per browser: a
 * phone may be dark while the office computer is not.
 */
export function setTheme(theme: Theme): void {
  writeCookie(THEME_COOKIE, theme);
  document.documentElement.dataset.theme = theme;
}
