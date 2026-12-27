import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { usePackageText } from './usePackageText';

const textIn = (locale: string) =>
  renderHook(() => usePackageText(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale={locale} messages={{}}>
        {children}
      </NextIntlClientProvider>
    ),
  }).result.current;

it('translates what the built-in apps say and leaves every other text alone', () => {
  expect(textIn('en')('Tìm trang')).toBe('Search pages');
  expect(textIn('vi')('Tìm trang')).toBe('Tìm trang');
  for (const name of ['add_item', 'constructor', '__proto__', 'toString']) {
    expect(textIn('en')(name)).toBe(name);
  }
});
