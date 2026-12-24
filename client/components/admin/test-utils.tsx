import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import messages from '@/messages/vi.json';

export function renderAdmin(node: () => ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => (
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>{node()}</QueryClientProvider>
    </NextIntlClientProvider>
  );
  const view = render(page());
  return {
    ...view,
    qc,
    update: () => view.rerender(page()),
    user: userEvent.setup({ delay: null }),
  };
}
