import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { codeMark, type ShareInfo, type ShareRequest } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ShareButton } from './index';

const t = messages.share;
let shares: ShareInfo[];
let sent: ShareRequest[];

beforeEach(() => {
  shares = [];
  sent = [];
  apiFetch.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      shares = shares.filter((s) => !path.endsWith(s.id));
      return undefined;
    }
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string) as ShareRequest;
      sent.push(body);
      const pageKey = body.page?.key ?? null;
      const old = shares.find((s) => s.pageKey === pageKey);
      const made: ShareInfo = {
        id: old?.id ?? `s-${pageKey}`,
        token: old?.token ?? `token-${pageKey}`,
        conversationId: 'c1',
        pageKey,
        pageMark: body.page ? codeMark(body.page.code) : null,
        title: 'Lịch',
        files: body.files,
        sharedAt: '2026-12-27T03:00:00.000Z',
      };
      shares = [made, ...shares.filter((s) => s !== old)];
      return made;
    }
    return { items: shares };
  });
});

async function open(page?: ShareRequest['page']) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        <ShareButton conversationId="c1" page={page} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: page ? t.pageTitle : t.chatTitle }));
  return user;
}
const address = () => screen.findByRole<HTMLInputElement>('textbox', { name: t.address });

describe('ShareButton', () => {
  it('shares nothing by itself, and without files unless they are asked for', async () => {
    const user = await open();
    const create = await screen.findByRole('button', { name: t.create });
    expect(sent).toEqual([]);
    expect(screen.getByRole('switch', { name: new RegExp(t.files) })).not.toBeChecked();
    await user.click(create);
    expect((await address()).value).toBe(`${window.location.origin}/s/token-null`);
    expect(sent).toEqual([{ files: false }]);
  });

  it('puts the files behind the link only when the content is renewed', async () => {
    const user = await open();
    await user.click(await screen.findByRole('button', { name: t.create }));
    await address();
    await user.click(screen.getByRole('switch', { name: new RegExp(t.files) }));
    expect(screen.getByText(t.filesChanged)).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: t.renew }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ files: true, renew: 's-null' }));
    await waitFor(() => expect(screen.queryByText(t.filesChanged)).toBeNull());
  });

  it('turns the link off and offers a new one', async () => {
    const user = await open();
    await user.click(await screen.findByRole('button', { name: t.create }));
    await user.click(await screen.findByRole('button', { name: t.off }));
    expect(await screen.findByRole('button', { name: t.create })).toBeInTheDocument();
    expect(shares).toEqual([]);
  });

  it('gives a page a link of its own, beside that of the chat', async () => {
    shares = [
      {
        id: 's-chat',
        token: 'chat',
        conversationId: 'c1',
        pageKey: null,
        pageMark: null,
        title: 'Chat',
        files: true,
        sharedAt: '2026-12-27T03:00:00.000Z',
      },
    ];
    const page = { key: 'html:lịch', code: '<html></html>' };
    const user = await open(page);
    expect(screen.queryByRole('switch')).toBeNull();
    await user.click(await screen.findByRole('button', { name: t.create }));
    expect((await address()).value).toMatch(/\/s\/token-html:lịch$/);
    expect(sent).toEqual([{ files: false, page }]);
  });

  it('says when the link shows another version, and switches it', async () => {
    const page = { key: 'html:lịch', code: '<html>2</html>' };
    shares = [
      {
        id: 's-page',
        token: 'page',
        conversationId: 'c1',
        pageKey: page.key,
        pageMark: codeMark('<html>1</html>'),
        title: 'Lịch',
        files: false,
        sharedAt: '2026-12-27T03:00:00.000Z',
      },
    ];
    const user = await open(page);
    expect(await screen.findByText(t.otherVersion)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.renew }));
    await waitFor(() => expect(screen.queryByText(t.otherVersion)).toBeNull());
    expect(sent).toEqual([{ files: false, renew: 's-page', page }]);
  });
});
