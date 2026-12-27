import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { asTheme } from '@/libs/theme';
import { useTheme } from './useTheme';

afterEach(() => {
  delete document.documentElement.dataset.theme;
  document.cookie = 'theme=; path=/; max-age=0';
});

it('follows the device until something is chosen, then keeps the choice in a cookie', async () => {
  const { result } = renderHook(() => useTheme());
  expect(result.current[0]).toBe('system');
  await act(async () => result.current[1]('dark'));
  expect(result.current[0]).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(document.cookie).toContain('theme=dark');
});

it('takes no other value from the cookie', () => {
  expect(asTheme('dark')).toBe('dark');
  expect(asTheme('"><script>')).toBe('system');
  expect(asTheme(undefined)).toBe('system');
});
