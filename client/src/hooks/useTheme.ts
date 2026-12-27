import { useSyncExternalStore } from 'react';
import { asTheme, setTheme, type Theme } from '@/libs/theme';

/** Follows `<html data-theme>`, which the server set from the cookie. */
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export function useTheme(): [Theme | null, (theme: Theme) => void] {
  const theme = useSyncExternalStore(
    subscribe,
    () => asTheme(document.documentElement.dataset.theme),
    // Not known while the server renders: nothing is chosen rather than the wrong one.
    () => null,
  );
  return [theme, setTheme];
}
