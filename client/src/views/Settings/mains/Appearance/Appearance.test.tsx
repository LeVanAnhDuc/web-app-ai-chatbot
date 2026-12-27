import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

import { Appearance } from './index';

afterEach(() => {
  document.cookie = 'locale=; path=/; max-age=0';
  document.cookie = 'theme=; path=/; max-age=0';
  delete document.documentElement.dataset.theme;
});

it('changes the colours at once and asks the server for the other language', async () => {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <Appearance />
    </NextIntlClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: messages.settings.themeDark }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(screen.getByRole('radio', { name: 'Tiếng Việt' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'English' }));
  expect(document.cookie).toContain('locale=en');
  expect(refresh).toHaveBeenCalledOnce();
});
