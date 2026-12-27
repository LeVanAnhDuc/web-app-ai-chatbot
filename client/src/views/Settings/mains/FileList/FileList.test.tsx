import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredFile } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import { FileList } from './index';

const t = messages.files;
const file = (id: string, over: Partial<StoredFile> = {}): StoredFile => ({
  id,
  name: `${id}.txt`,
  kind: 'file',
  size: 2048,
  createdAt: '2026-12-24T03:00:00.000Z',
  conversation: { id: 'c1', title: 'Hoá đơn' },
  messageId: 'm 1',
  ...over,
});

let stored: StoredFile[];
let failDelete: ApiError | null;

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        <FileList />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe('FileList', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    stored = [file('a'), file('b')];
    failDelete = null;
    apiFetch.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        if (failDelete) throw failDelete;
        stored = stored.filter((f) => !path.endsWith(f.id));
        return undefined;
      }
      if (path.endsWith('/text')) return { text: 'Tổng: 42' };
      return { items: stored, nextCursor: null, used: 50 * 1024 * 1024 };
    });
  });

  it('shows the files, the room they take and the chat of each', async () => {
    setup();
    const list = await screen.findByRole('list', { name: t.title });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuetext', 'Đã dùng 50 MB / 200 MB');
    expect(within(list).getAllByRole('link')[0]).toHaveAttribute('href', '/c/c1?m=m%201');
    expect(within(list).getAllByText(/2 KB · 24\/12\/2026/)).toHaveLength(2);
  });

  it('links a file the AI made, which no message sent, to its chat', async () => {
    stored = [file('a', { messageId: null })];
    setup();
    const list = await screen.findByRole('list', { name: t.title });
    expect(within(list).getByRole('link')).toHaveAttribute('href', '/c/c1');
  });

  it('opens a file and gives the focus back', async () => {
    const user = setup();
    const open = await screen.findByRole('button', { name: 'Xem a.txt' });
    await user.click(open);
    const dialog = await screen.findByRole('dialog', { name: 'a.txt' });
    expect(await within(dialog).findByText('Tổng: 42')).toBeInTheDocument();
    // The original was not kept, so there is nothing to download.
    expect(within(dialog).queryByRole('button', { name: t.download })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: t.close }));
    await waitFor(() => expect(open).toHaveFocus());
  });

  it('asks before it deletes', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Xoá a.txt' }));
    await user.click(screen.getByRole('button', { name: t.keep }));
    expect(stored).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Xoá a.txt' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/a\.txt sẽ mất khỏi tin nhắn/);
    await user.click(screen.getByRole('button', { name: t.delete }));
    await waitFor(() => expect(screen.queryByText('a.txt')).toBeNull());
    expect(screen.getByText('b.txt')).toBeInTheDocument();
  });

  it('keeps asking when deleting failed; one that is already gone counts as deleted', async () => {
    const user = setup();
    failDelete = new ApiError(500, null);
    await user.click(await screen.findByRole('button', { name: 'Xoá a.txt' }));
    await user.click(screen.getByRole('button', { name: t.delete }));
    await waitFor(() => expect(screen.getByRole('button', { name: t.delete })).toBeEnabled());
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    failDelete = new ApiError(404, null);
    stored = [file('b')];
    await user.click(screen.getByRole('button', { name: t.delete }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByText('a.txt')).toBeNull();
  });

  it('says so when there is none', async () => {
    stored = [];
    setup();
    expect(await screen.findByText(t.empty)).toBeInTheDocument();
  });
});
