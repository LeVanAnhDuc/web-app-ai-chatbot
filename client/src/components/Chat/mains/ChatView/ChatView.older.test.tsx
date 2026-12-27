import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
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

import { ChatView } from './index';
import { withUsage } from '@/test/chat';

const fetchMock = vi.fn();
const t = messages.chat;

/** Stands in for the browser's observer: `near()` reports the top of the list as in range. */
class FakeObserver {
  static live = new Set<FakeObserver>();
  static near() {
    for (const o of [...FakeObserver.live]) o.fire();
  }
  constructor(
    private readonly cb: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {}
  observe() {
    FakeObserver.live.add(this);
  }
  unobserve() {}
  disconnect() {
    FakeObserver.live.delete(this);
  }
  private fire() {
    this.cb(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

const msg = (id: string, role: 'user' | 'assistant' = 'user'): ChatMessage => ({
  id,
  role,
  parts: [{ type: 'text', text: `tin ${id}` }],
  ...(role === 'assistant' ? { metadata: { modelId: MODEL.id, status: 'complete' as const } } : {}),
});
const page = (ids: string[], olderCursor: string | null) =>
  new Response(JSON.stringify({ messages: ids.map((id) => msg(id)), olderCursor }), {
    status: 200,
  });

beforeEach(() => {
  FakeObserver.live.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', withUsage(fetchMock));
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(cursor: string | null = 'c1', initial = [msg('q'), msg('r', 'assistant')]) {
  const view = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatView
          id={crypto.randomUUID()}
          initialMessages={initial}
          initialOlderCursor={cursor}
          initialTitle="T"
          isNew={false}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return { ...view, user: userEvent.setup({ delay: null }) };
}
const shown = () =>
  screen.getAllByRole('article').map((a) => a.textContent?.match(/tin [a-z]/)?.[0]);
const near = () => act(() => FakeObserver.near());

describe('ChatView: older messages', () => {
  it('loads one page near the top, with a spinner line, and puts it first', async () => {
    let answer: (res: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    setup();
    expect([...FakeObserver.live][0]!.options?.rootMargin).toBe('400px 0px 0px 0px');
    expect(screen.queryByText(t.olderLoading)).toBeNull();
    near();
    near();
    expect(screen.getByText(t.olderLoading)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => answer(page(['a', 'b'], null)));
    expect(shown()).toEqual(['tin a', 'tin b', 'tin q', 'tin r']);
    expect(screen.queryByText(t.olderLoading)).toBeNull();
    // Nothing older is left: nothing is watched, nothing more is asked for.
    expect(FakeObserver.live.size).toBe(0);
  });

  it('keeps loading while the top stays in range (a page shorter than the screen)', async () => {
    fetchMock.mockResolvedValueOnce(page(['b'], 'c2')).mockResolvedValueOnce(page(['a'], null));
    setup();
    near();
    await screen.findByText('tin b');
    // Watching starts over after each page, which is what reports "still in range".
    await waitFor(() => expect(FakeObserver.live.size).toBe(1));
    near();
    await screen.findByText('tin a');
    expect(shown()).toEqual(['tin a', 'tin b', 'tin q', 'tin r']);
  });

  it('asks for nothing and shows no line when the conversation has no older messages', () => {
    setup(null);
    expect(FakeObserver.live.size).toBe(0);
    near();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the message being read at the same place on screen', async () => {
    // 100px per row, 44px for the loader line while there are older messages.
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      const rows = [...document.querySelectorAll('[data-message-row]')];
      const loader = document.querySelector('[data-older-loader]') ? 44 : 0;
      return loader + Math.max(0, rows.indexOf(this)) * 100;
    });
    fetchMock.mockResolvedValueOnce(page(['a', 'b', 'c'], null));
    const { container } = setup();
    const scroller = container.querySelector<HTMLElement>('[data-chat-scroller]')!;
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });
    scroller.scrollTop = 50;
    act(() => void scroller.dispatchEvent(new Event('scroll')));
    near();
    await screen.findByText('tin a');
    expect(scroller.scrollTop).toBe(50 + 300 - 44);
  });

  it('says so when a page fails and only tries again when asked', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{"code":"INTERNAL"}', { status: 500 }))
      .mockResolvedValueOnce(page(['a'], null));
    const { user } = setup();
    near();
    expect(await screen.findByText(t.olderFailed)).toBeInTheDocument();
    near();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: t.retry }));
    expect(await screen.findByText('tin a')).toBeInTheDocument();
    // The button is gone; focus waits at the message that was first, not on <body>.
    expect(screen.getByText('tin q').closest('[data-message-id]')).toHaveFocus();
  });

  it('loads older messages while an answer is streaming, without touching the stream', async () => {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const push = (chunk: object) =>
      stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/chat')
        ? new Response(new ReadableStream({ start: (c) => void (stream = c) }), {
            status: 200,
            headers: {
              'content-type': 'text/event-stream',
              'x-vercel-ai-ui-message-stream': 'v1',
            },
          })
        : page(['a'], null),
    );
    const { user } = setup();
    await user.type(screen.getByRole('textbox', { name: t.composerLabel }), 'hỏi{Enter}');
    await waitFor(() => expect(stream).toBeDefined());
    await act(async () => {
      push({ type: 'start', messageId: 'live' });
      push({ type: 'text-start', id: 't' });
      push({ type: 'text-delta', id: 't', delta: 'nửa đầu' });
    });
    await screen.findByText('nửa đầu');
    near();
    await screen.findByText('tin a');
    await act(async () => {
      push({ type: 'text-delta', id: 't', delta: ' nửa sau' });
      push({ type: 'text-end', id: 't' });
      push({ type: 'finish' });
      stream.close();
    });
    expect(await screen.findByText('nửa đầu nửa sau')).toBeInTheDocument();
    expect(shown()[0]).toBe('tin a');
  });

  it('starts the older pages over when CHAT_DUPLICATE reloads the conversation', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/chat')) return new Response('{"code":"CHAT_DUPLICATE"}', { status: 409 });
      if (url.includes('/messages?')) return page(['a'], null);
      return page(['x', 'y'], 'c5');
    });
    const { user } = setup();
    near();
    await screen.findByText('tin a');
    await user.type(screen.getByRole('textbox', { name: t.composerLabel }), 'hỏi{Enter}');
    await screen.findByText('tin x');
    expect(shown()).toEqual(['tin x', 'tin y']);
    await waitFor(() => expect(FakeObserver.live.size).toBe(1));
    near();
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter((c) => c[0].includes('cursor=c5'))).toHaveLength(1),
    );
  });
});
