import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { API_URL } from '@/libs/api';
import type { ChatMessage } from '@/libs/chatTransport';

const MODEL: ModelInfo = {
  id: 'gemini-flash-lite',
  provider: 'gemini',
  label: 'Gemini Flash Lite',
  descriptionKey: 'models.gemini-flash-lite.description',
};
vi.mock('@/hooks/useModels', () => ({
  useModels: () => ({
    models: [MODEL],
    voice: { listen: false, speak: false },
    status: 'ready',
    retry: vi.fn(),
  }),
  useSelectedModel: () => [MODEL, vi.fn()],
}));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
// Like Next's router: the hook follows the address bar, native history calls included.
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (listener) => {
            window.addEventListener('test:url', listener);
            return () => window.removeEventListener('test:url', listener);
          },
          () => window.location.search,
        ),
      ),
  };
});

import { ChatView } from './index';
import { withUsage } from '@/test/chat';

const fetchMock = vi.fn();
const t = messages.chat;
/** New for every test: a conversation written to is read again when it is reopened. */
let ID: string;
const msg = (id: string): ChatMessage => ({
  id,
  role: id.startsWith('a') ? 'assistant' : 'user',
  parts: [{ type: 'text', text: `tin ${id}` }],
  ...(id.startsWith('a') ? { metadata: { modelId: MODEL.id, status: 'complete' as const } } : {}),
});
const around = (ids: string[], aroundFound: boolean, olderCursor: string | null = null) =>
  new Response(JSON.stringify({ messages: ids.map(msg), olderCursor, aroundFound }));

const realReplace = window.history.replaceState.bind(window.history);
/** A navigation to `url`, as a click on a search result does. */
const go = (url: string) =>
  act(() => {
    realReplace({ from: 'test' }, '', url);
    window.dispatchEvent(new Event('test:url'));
  });

beforeEach(() => {
  ID = crypto.randomUUID();
  fetchMock.mockReset();
  toast.mockReset();
  vi.stubGlobal('fetch', withUsage(fetchMock));
  vi.spyOn(window.history, 'replaceState').mockImplementation((data, unused, url) => {
    realReplace(data, unused, url);
    window.dispatchEvent(new Event('test:url'));
  });
  // 100px per row in a 400px window over 2000px of messages.
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    const row = this.closest('[data-message-row]');
    return Math.max(0, [...document.querySelectorAll('[data-message-row]')].indexOf(row!)) * 100;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  realReplace(null, '', '/');
});

const LIVE = ['u5', 'a5', 'u6', 'a6', 'u7', 'a7'];
function setup(url: string) {
  realReplace(null, '', url);
  const { container } = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatView
          id={ID}
          initialMessages={LIVE.map(msg)}
          initialOlderCursor="c1"
          initialTitle="T"
          isNew={false}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return container.querySelector<HTMLElement>('[data-chat-scroller]')!;
}
const target = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;

const shownIds = () =>
  [...document.querySelectorAll('[data-message-id]')].map((el) =>
    el.getAttribute('data-message-id'),
  );

describe('ChatView: opening at a message (?m=)', () => {
  it('scrolls to a loaded message, focuses it, outlines it for 2 seconds and cleans the URL', async () => {
    vi.useFakeTimers();
    const scroller = setup(`/c/${ID}?m=a6&x=1`);
    expect(target('a6')).toHaveFocus();
    expect(target('a6')).toHaveAttribute('data-jumped');
    // Row 3 sits at 300px; centred in a 400px window.
    expect(scroller.scrollTop).toBe(150);

    // Not in the same task: Next only follows history calls once its own effects have run.
    expect(window.location.search).toBe('?m=a6&x=1');
    act(() => void vi.advanceTimersByTime(1));
    expect(window.location.pathname + window.location.search).toBe(`/c/${ID}?x=1`);

    act(() => void vi.advanceTimersByTime(1900));
    expect(target('a6')).toHaveAttribute('data-jumped');
    act(() => void vi.advanceTimersByTime(200));
    expect(target('a6')).not.toHaveAttribute('data-jumped');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks once for the part around a message that is not loaded, then does the same', async () => {
    fetchMock.mockImplementation(async () => around(['u1', 'a1', 'u2', 'a2', ...LIVE], true));
    setup(`/c/${ID}?m=u2`);
    await waitFor(() => expect(target('u2')).toHaveFocus());
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      `${API_URL}/conversations/${ID}?around=u2`,
    ]);
    expect(
      [...document.querySelectorAll('[data-message-id]')].map((el) =>
        el.getAttribute('data-message-id'),
      ),
    ).toEqual(['u1', 'a1', 'u2', 'a2', ...LIVE]);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('works for a message written elsewhere after this tab loaded', async () => {
    fetchMock.mockImplementation(async () => around([...LIVE, 'u8', 'a8'], true, 'c9'));
    setup(`/c/${ID}?m=u8`);
    await waitFor(() => expect(target('u8')).toHaveFocus());
    expect(document.querySelectorAll('[data-message-id]')).toHaveLength(8);
  });

  it.each([
    ['the message is gone', async () => around(LIVE, false)],
    ['the request fails', async () => new Response('{"code":"INTERNAL"}', { status: 500 })],
  ])('says so and stays at the end when %s', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    const scroller = setup(`/c/${ID}?m=gone`);
    const end = scroller.scrollTop;
    await waitFor(() => expect(toast).toHaveBeenCalledWith(t.jumpFailed));
    expect(scroller.scrollTop).toBe(end);
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText('tin u7')).toBeInTheDocument();
  });

  it('replaces the live messages when the page shares none of them', async () => {
    fetchMock.mockImplementation(async () => around(['u8', 'a8', 'u9', 'a9'], true, 'c9'));
    setup(`/c/${ID}?m=u9`);
    await waitFor(() => expect(target('u9')).toHaveFocus());
    expect(shownIds()).toEqual(['u8', 'a8', 'u9', 'a9']);
  });

  describe('while an edit is unconfirmed', () => {
    /** Edits u5 and loses the request, then opens `?m=<id>`. */
    async function jumpDuringEdit(id: string, page: string[]) {
      fetchMock.mockImplementation(async (url: string) => {
        if (url.endsWith('/chat')) throw new TypeError('Failed to fetch');
        return around(page, true);
      });
      setup(`/c/${ID}`);
      const u = userEvent.setup({ delay: null });
      const row = target('u5').closest<HTMLElement>('[data-message-row]')!;
      await u.click(within(row).getByRole('button', { name: t.edit }));
      await u.clear(screen.getByRole('textbox', { name: t.edit }));
      await u.type(screen.getByRole('textbox', { name: t.edit }), 'mới{Enter}');
      await screen.findByRole('alert');
      go(`/c/${ID}?m=${id}`);
    }

    it('does not bring back the messages it replaces', async () => {
      await jumpDuringEdit('u1', ['u1', 'a1', ...LIVE]);
      await waitFor(() => expect(target('u1')).toHaveFocus());
      expect(shownIds().slice(0, 2)).toEqual(['u1', 'a1']);
      expect(shownIds()).toHaveLength(3);
      expect(screen.getByText('mới')).toBeInTheDocument();
    });

    it('cannot open one of them', async () => {
      await jumpDuringEdit('u7', ['u1', 'a1', ...LIVE]);
      await waitFor(() => expect(toast).toHaveBeenCalledWith(t.jumpFailed));
      expect(shownIds()).toHaveLength(1);
      expect(screen.getByText('mới')).toBeInTheDocument();
    });
  });

  it('jumps again when the same result is opened a second time', async () => {
    const scroller = setup(`/c/${ID}?m=a6`);
    await waitFor(() => expect(window.location.search).toBe(''));
    scroller.scrollTop = 1600;
    act(() => target('a6').blur());
    go(`/c/${ID}?m=a6`);
    expect(scroller.scrollTop).toBe(150);
    expect(target('a6')).toHaveFocus();
  });

  it('moves the outline when another message is opened meanwhile', async () => {
    setup(`/c/${ID}?m=a6`);
    await waitFor(() => expect(window.location.search).toBe(''));
    go(`/c/${ID}?m=u5`);
    expect(target('a6')).not.toHaveAttribute('data-jumped');
    expect(target('u5')).toHaveAttribute('data-jumped');
  });

  it('is not pulled back to the end when the content grows afterwards', async () => {
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const scroller = setup(`/c/${ID}?m=a6`);
    act(() => observers.forEach((cb) => cb()));
    expect(scroller.scrollTop).toBe(150);
  });
});
