import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it } from 'vitest';
import messages from '@/locales/vi';
import { LostConnection } from './index';

function setup(pluginId?: string) {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <LostConnection name="Notion" pluginId={pluginId} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

it('names the app and opens its page in a new tab', () => {
  setup('i-notion');
  expect(screen.getByText('Notion đã mất kết nối')).toBeInTheDocument();
  expect(screen.getByText('Đăng nhập lại để AI dùng tiếp ứng dụng này.')).toBeInTheDocument();
  const link = screen.getByRole('link', { name: 'Kết nối lại Notion (mở tab mới)' });
  expect(link).toHaveTextContent('Kết nối lại');
  expect(link).toHaveAttribute('href', '/plugins/i-notion');
  expect(link).toHaveAttribute('target', '_blank');
});

it('has no link when the app is not known', () => {
  setup();
  expect(screen.queryByRole('link')).toBeNull();
});
