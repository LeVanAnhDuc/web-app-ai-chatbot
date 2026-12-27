import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import type { ShareInfo } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ShareList } from './index';

const share = (id: string, over: Partial<ShareInfo> = {}): ShareInfo => ({
  id,
  token: `token-${id}`,
  conversationId: 'c1',
  pageKey: null,
  pageMark: null,
  title: `Chat ${id}`,
  files: false,
  sharedAt: '2026-12-27T03:00:00.000Z',
  ...over,
});

it('lists the links that are on; one can be copied and turned off', async () => {
  let shares = [share('a', { files: true }), share('b', { pageKey: 'html:', title: '' })];
  apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method !== 'DELETE') return { items: shares };
    shares = shares.filter((s) => path !== `/shares/${s.id}`);
    return undefined;
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        <ShareList />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  expect(await screen.findAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText(/^Cuộc chat · kèm file · /)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Sao chép link của Chat a' }));
  expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/s/token-a`);

  await user.click(screen.getByRole('button', { name: 'Tắt link của Chat a' }));
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
  expect(screen.getByText(messages.share.untitled)).toBeInTheDocument();
  expect(document.activeElement).toBe(screen.getByText(messages.share.listLead));
});
