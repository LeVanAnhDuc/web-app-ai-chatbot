import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ConversationPage } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import messages from '@/messages/vi.json';
import { ApiError } from '@/lib/api';
import { registerChatStop } from '@/lib/chat-stops';
import { conversationsKey } from '@/constants/query-keys';

const { apiFetch, replace, pathname, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  replace: vi.fn(),
  pathname: { value: '/' },
  toast: { error: vi.fn() },
}));

vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), apiFetch }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname.value,
}));
vi.mock('sonner', () => ({ toast }));

import { DeleteConversationDialog } from './delete-conversation-dialog';

const A = { id: 'a', title: 'Câu hỏi A', lastMessageAt: '2026-12-21T04:00:00.000Z' };
const B = { id: 'b', title: 'Câu hỏi B', lastMessageAt: '2026-12-21T03:00:00.000Z' };

let qc: QueryClient;
let onOpenChange: Mock<(open: boolean) => void>;

function items() {
  return qc
    .getQueryData<InfiniteData<ConversationPage>>(conversationsKey)
    ?.pages.flatMap((p) => p.items.map((i) => i.id));
}

function setup() {
  qc = new QueryClient();
  qc.setQueryData<InfiniteData<ConversationPage, string | null>>(conversationsKey, {
    pages: [{ items: [A, B], nextCursor: null }],
    pageParams: [null],
  });
  onOpenChange = vi.fn<(open: boolean) => void>();
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        <DeleteConversationDialog conversation={A} open onOpenChange={onOpenChange} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup({ delay: null });
}

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue(undefined);
  replace.mockReset();
  toast.error.mockReset();
  pathname.value = '/c/b';
});
afterEach(() => vi.restoreAllMocks());

const confirm = () => screen.getByRole('button', { name: 'Xoá cuộc chat' });

describe('DeleteConversationDialog', () => {
  it('shows the confirmation copy and focuses Huỷ by default', async () => {
    setup();
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByText('Xoá cuộc chat này?')).toBeInTheDocument();
    expect(
      screen.getByText('“Câu hỏi A” và toàn bộ tin nhắn trong đó sẽ bị xoá. Không khôi phục được.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Huỷ' })).toHaveFocus();
  });

  it('confirm sends DELETE, drops the row from the cache and closes, leaving the page alone', async () => {
    const u = setup();
    await u.click(confirm());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(apiFetch).toHaveBeenCalledWith('/conversations/a', { method: 'DELETE' });
    expect(items()).toEqual(['b']);
    expect(replace).not.toHaveBeenCalled();
  });

  it('deleting the open conversation goes to /', async () => {
    pathname.value = '/c/a';
    const u = setup();
    await u.click(confirm());
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  });

  it('stops the open, streaming conversation before DELETE and shows no error toast', async () => {
    pathname.value = '/c/a';
    const stop = vi.fn().mockResolvedValue(undefined);
    const unregister = registerChatStop('a', stop);
    const u = setup();
    await u.click(confirm());
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop.mock.invocationCallOrder[0]).toBeLessThan(apiFetch.mock.invocationCallOrder[0]);
    expect(toast.error).not.toHaveBeenCalled();
    unregister();
  });

  it('treats 404 as success: the conversation is already gone', async () => {
    apiFetch.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND' }));
    const u = setup();
    await u.click(confirm());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(items()).toEqual(['b']);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('other failures keep the row and the dialog, and toast the reason', async () => {
    apiFetch.mockRejectedValue(new ApiError(500, { code: 'INTERNAL' }));
    const u = setup();
    await u.click(confirm());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(messages.errors.INTERNAL));
    expect(items()).toEqual(['a', 'b']);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(replace).not.toHaveBeenCalled();
    expect(confirm()).toBeEnabled();
  });
});
