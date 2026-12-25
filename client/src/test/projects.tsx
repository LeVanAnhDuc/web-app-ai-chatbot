import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderOptions } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { ProjectDetail } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

export const detail = (over: Partial<ProjectDetail> = {}): ProjectDetail => ({
  id: 'p1',
  name: 'Luận văn thạc sĩ',
  description: 'Thói quen đọc',
  updatedAt: '2026-12-21T04:00:00.000Z',
  conversationCount: 12,
  documentCount: 1,
  instructions: 'Văn phong học thuật.',
  useAccountInstructions: true,
  defaultModelId: null,
  documents: [
    { id: 'd1', name: 'de-cuong.md', charCount: 8200, createdAt: '2026-12-21T04:00:00.000Z' },
  ],
  documentChars: 8200,
  ...over,
});

export function renderPage(ui: ReactNode, options?: Pick<RenderOptions, 'wrapper'>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
    options,
  );
  return { ...view, qc, user: userEvent.setup({ delay: null }) };
}
