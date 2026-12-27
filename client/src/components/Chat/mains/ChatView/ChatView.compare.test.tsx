import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode } from 'react';
import type { CompareEvent, InstalledPlugin, ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { stopChat } from '@/libs/chatStops';
import type { ChatMessage } from '@/libs/chatTransport';
import { clearRateLimited, isRateLimited } from '@/libs/rateLimitedModels';

const model = (id: string, provider: ModelInfo['provider'], label: string): ModelInfo => ({
  id,
  provider,
  label,
  descriptionKey: 'models.gemini-flash-lite.description',
});
const A = model('ma', 'gemini', 'Model A');
const B = model('mb', 'openrouter', 'Model B');
const C = model('mc', 'groq', 'Model C');

const modelsState = vi.hoisted(() => ({
  models: [] as ModelInfo[],
  status: 'ready' as const,
  voice: { listen: false, speak: false },
  retry: vi.fn(),
}));
vi.mock('@/hooks/useModels', async () => {
  const { useState } = await import('react');
  return {
    useModels: () => modelsState,
    useSelectedModel: (models: ModelInfo[]) => {
      const [id, setId] = useState<string | null>(null);
      return [models.find((m) => m.id === id) ?? models[0] ?? null, setId];
    },
  };
});
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { ChatView } from './index';
import { withUsage } from '@/test/chat';
import { notionInstalled } from '@/test/plugins';

const t = messages.chat;
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const lost = () => Promise.reject(new TypeError('Failed to fetch'));

/** A `/chat/compare` response the test feeds by hand; an abort breaks it like the browser does. */
function live() {
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (out = c) });
  const encode = (e: CompareEvent) => new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`);
  return {
    respond: (init?: RequestInit) => {
      init?.signal?.addEventListener('abort', () =>
        out.error(new DOMException('aborted', 'AbortError')),
      );
      return new Response(body, { status: 200 });
    },
    send: (...events: CompareEvent[]) =>
      act(async () => {
        for (const e of events) out.enqueue(encode(e));
        await new Promise((r) => setTimeout(r, 5));
      }),
    close: () =>
      act(async () => {
        out.close();
        await new Promise((r) => setTimeout(r, 5));
      }),
    lose: () => act(async () => out.error(new TypeError('network error'))),
  };
}
const START: CompareEvent = {
  type: 'start',
  compareId: 'c1',
  sides: [
    { messageId: 'l', modelId: A.id },
    { messageId: 'r', modelId: B.id },
  ],
};
const delta = (side: 0 | 1, text: string): CompareEvent => ({ type: 'delta', side, text });
const end = (side: 0 | 1): CompareEvent => ({ type: 'end', side, status: 'complete' });
const fail = (side: 0 | 1): CompareEvent => ({
  type: 'end',
  side,
  status: 'error',
  errorCode: 'PROVIDER_RATE_LIMITED',
});
const DONE: CompareEvent = { type: 'done' };

function chatStream(text: string): Response {
  const chunks = [
    { type: 'start', messageId: `r-${text}` },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: text },
    { type: 'text-end', id: 't1' },
    { type: 'finish' },
  ];
  return new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''), {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}

type Answer = (init?: RequestInit) => Response | Promise<Response>;
let plugins: InstalledPlugin[] = [];
/** What each endpoint answers; a list is used up in turn. */
let server: { compare: Answer[]; chat: Answer[]; pick: Answer[]; read: Answer };

const user = (id: string): ChatMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: `hỏi ${id}` }],
});
const reply = (id: string): ChatMessage => ({
  id,
  role: 'assistant',
  parts: [{ type: 'text', text: `đáp ${id}` }],
  metadata: { modelId: A.id, status: 'complete' },
});
const pair = (picked: 'l' | 'r' | null = null): ChatMessage[] =>
  (['l', 'r'] as const).map((id) => ({
    id,
    role: 'assistant',
    parts: [{ type: 'text', text: `câu ${id}` }],
    metadata: {
      modelId: id === 'l' ? A.id : B.id,
      status: 'complete',
      compare: { id: 'c1', picked: picked && picked === id },
    },
  }));

beforeEach(() => {
  modelsState.models = [A, B, C];
  plugins = [];
  modelsState.retry.mockReset();
  toast.mockReset();
  toast.error.mockReset();
  server = { compare: [], chat: [], pick: [], read: () => json({}, 500) };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/chat/compare')) return server.compare.shift()!(init);
    if (url.endsWith('/chat')) return server.chat.shift()!(init);
    if (url.endsWith('/pick')) return server.pick.shift()!(init);
    if (url.endsWith('/skills')) return json({ skills: [] });
    if (url.endsWith('/plugins')) return json({ plugins });
    return server.read(init);
  });
  vi.stubGlobal('fetch', withUsage(fetchMock));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearRateLimited();
});

function setup(initial: ChatMessage[] = [], isNew = initial.length === 0) {
  const id = crypto.randomUUID();
  const hooks = { onConversationActivity: vi.fn(), onStreamEnd: vi.fn() };
  const view = (
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatView
          id={id}
          initialMessages={initial}
          initialOlderCursor={null}
          initialTitle={isNew ? null : 'T'}
          isNew={isNew}
          {...hooks}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
  // Like `next dev`, which runs every effect twice.
  const { unmount } = render(view, { wrapper: StrictMode });
  return { id, unmount, ...hooks, user: userEvent.setup({ delay: null }) };
}
type U = ReturnType<typeof userEvent.setup>;

const box = () => screen.getByLabelText(t.composerLabel);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const pickers = () =>
  [t.compareFirst, t.compareSecond].map((label) => button(new RegExp(`^${label}`)));
const item = async (u: U) => {
  await u.click(button(t.add));
  return screen.findByRole('menuitem', { name: new RegExp(t.compare) });
};
const turnOn = async (u: U) => u.click(await item(u));
const calls = (path: string) =>
  fetchMock.mock.calls
    .filter((c) => String(c[0]).endsWith(path))
    .map((c) => JSON.parse((c[1] as RequestInit).body as string));
const column = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;
const pickIn = (id: string) => within(column(id)).queryByRole('button', { name: t.pick });
const status = () =>
  screen
    .getAllByRole('status')
    .map((el) => el.textContent)
    .join('|');
const rowOf = (text: string) => screen.getByText(text).closest<HTMLElement>('[data-message-row]')!;

/** Turns compare on and asks; the test feeds the answers. */
async function ask(u: U, text = 'hỏi gì') {
  const stream = live();
  server.compare.push(stream.respond);
  await turnOn(u);
  await u.type(box(), `${text}{Enter}`);
  return stream;
}
async function answered(u: U) {
  const stream = await ask(u);
  await stream.send(START, delta(0, 'câu l'), delta(1, 'câu r'), end(0), end(1), DONE);
  await stream.close();
}

describe('ChatView: comparing two models', () => {
  describe('the mode', () => {
    it('is turned on from the plus menu, and off with the cross', async () => {
      const { user: u } = setup();
      await turnOn(u);
      expect(box()).toHaveFocus();
      expect(pickers()[0]).toHaveTextContent('Model A');
      expect(pickers()[1]).toHaveTextContent('Model B');
      await u.click(button(t.compareOff));
      expect(screen.queryByRole('button', { name: t.compareOff })).toBeNull();
      expect(button(/Model A/)).toBeInTheDocument();
      expect(box()).toHaveFocus();
    });

    it('never holds the same model twice: taking the other one swaps them', async () => {
      const { user: u } = setup();
      await turnOn(u);
      await u.click(pickers()[0]!);
      await u.click(await screen.findByRole('menuitemradio', { name: /Model B/ }));
      expect(pickers()[0]).toHaveTextContent('Model B');
      expect(pickers()[1]).toHaveTextContent('Model A');
      await u.click(pickers()[1]!);
      await u.click(await screen.findByRole('menuitemradio', { name: /Model C/ }));
      expect(pickers()[0]).toHaveTextContent('Model B');
      expect(pickers()[1]).toHaveTextContent('Model C');
    });

    it('keeps the reason within reach of the keyboard, and does nothing when chosen', async () => {
      modelsState.models = [A];
      const { user: u } = setup();
      button(t.add).focus();
      await u.keyboard('{Enter}');
      const compare = await screen.findByRole('menuitem', { name: new RegExp(t.compare) });
      await u.keyboard('{Home}{ArrowDown}');
      expect(compare).toHaveFocus();
      await u.keyboard('{Enter}');
      expect(compare).toBeInTheDocument();
      await u.click(compare);
      expect(compare).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t.compareOff })).toBeNull();
    });

    it('is disabled with the reason when only one model is usable', async () => {
      modelsState.models = [A];
      const { user: u } = setup();
      const compare = await item(u);
      expect(compare).toHaveAttribute('aria-disabled', 'true');
      expect(compare).toHaveTextContent('Hiện chỉ có 1 model dùng được, cần ít nhất 2.');
    });

    it('says why and sends normally when one of the models is no longer available', async () => {
      server.compare.push(() =>
        json({ code: 'VALIDATION_FAILED', fields: { modelIds: 'MODEL_UNAVAILABLE' } }, 400),
      );
      server.chat.push(() => chatStream('đáp thường'));
      const { user: u } = setup();
      await turnOn(u);
      await u.type(box(), 'hỏi gì{Enter}');
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(messages.errors.MODEL_UNAVAILABLE),
      );
      // Nothing was stored: the text is back in the box and the mode is off.
      await waitFor(() => expect(box()).toHaveValue('hỏi gì'));
      expect(screen.queryByRole('button', { name: t.compareOff })).toBeNull();
      expect(modelsState.retry).toHaveBeenCalled();
      await u.type(box(), '{Enter}');
      expect(await screen.findByText('đáp thường')).toBeInTheDocument();
    });
  });

  it('asks both models once and fills both columns as events arrive', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const { id, user: u, onConversationActivity, onStreamEnd } = setup();
    const stream = await ask(u);
    expect(calls('/chat/compare')).toEqual([
      {
        conversationId: id,
        isNew: true,
        modelIds: [A.id, B.id],
        message: {
          id: expect.any(String),
          role: 'user',
          parts: [{ type: 'text', text: 'hỏi gì' }],
        },
      },
    ]);
    // Accepted: the conversation exists from here on.
    expect(replaceState).toHaveBeenCalledWith(null, '', `/c/${id}`);
    expect(onConversationActivity).toHaveBeenCalledTimes(1);

    await stream.send(START, delta(0, 'Xin'), delta(1, 'Chào'), delta(0, ' chào'));
    const left = within(column('l'));
    const right = within(column('r'));
    expect(left.getByText('Xin chào')).toBeInTheDocument();
    expect(right.getByText('Chào')).toBeInTheDocument();
    expect(left.getByText('Model A · Gemini')).toBeInTheDocument();
    expect(right.getByText('Model B · OpenRouter')).toBeInTheDocument();
    expect(column('l').querySelector('[data-rail]')).toHaveAttribute('data-provider', 'gemini');
    expect(column('r').querySelector('[data-rail]')).toHaveAttribute('data-provider', 'openrouter');

    // One side is done, the other is not: nothing can be picked yet.
    await stream.send(end(0));
    expect(pickIn('l')).toBeDisabled();
    expect(pickIn('r')).toBeDisabled();
    expect(left.getByRole('button', { name: t.copyReply })).toBeInTheDocument();
    expect(box()).toHaveAttribute('readonly');
    expect(status()).toContain(t.answering);

    await stream.send(end(1), DONE);
    await stream.close();
    expect(pickIn('l')).toBeEnabled();
    expect(pickIn('r')).toBeEnabled();
    expect(status()).toContain(t.compareReady);
    expect(box()).toHaveAttribute('placeholder', t.pickFirst);
    expect(screen.queryByRole('button', { name: t.regenerate })).toBeNull();
    expect(onStreamEnd).toHaveBeenCalledWith(id);
    expect(screen.getAllByText('Chào')).toHaveLength(1);
  });

  it('a side that failed shows its error instead of the button', async () => {
    const { user: u } = setup();
    const stream = await ask(u);
    await stream.send(START, fail(0), delta(1, 'ổn'), end(1), DONE);
    await stream.close();
    const left = within(column('l'));
    expect(left.getByRole('alert')).toHaveTextContent('Gemini đã hết hạn mức miễn phí');
    expect(left.queryByRole('button', { name: t.retry })).toBeNull();
    expect(pickIn('l')).toBeNull();
    expect(pickIn('r')).toBeEnabled();
    expect(isRateLimited(A.id)).toBe(true);
  });

  describe('picking', () => {
    it('collapses the other answer, turns compare off and goes on with that model', async () => {
      server.pick.push(() => json({ messageId: 'r' }));
      server.chat.push(() => chatStream('tiếp nhé'));
      const { id, user: u } = setup();
      await answered(u);
      await u.click(pickIn('r')!);
      const other = await screen.findByRole('button', { name: 'Xem câu của Model A' });
      expect(calls(`/conversations/${id}/compare/c1/pick`)).toHaveLength(1);
      expect(calls('/pick')).toEqual([{ messageId: 'r' }]);
      expect(screen.getByText('câu r')).toBeInTheDocument();
      expect(screen.queryByText('câu l')).toBeNull();
      expect(screen.queryByRole('button', { name: t.compareOff })).toBeNull();
      expect(button(/^Model B/)).toBeInTheDocument();
      expect(button(t.regenerate)).toBeInTheDocument();
      expect(box()).not.toHaveAttribute('readonly');
      expect(box()).toHaveFocus();

      expect(other).toHaveAttribute('aria-expanded', 'false');
      await u.click(other);
      expect(screen.getByText('câu l')).toBeInTheDocument();
      await u.click(button('Ẩn câu của Model A'));
      expect(screen.queryByText('câu l')).toBeNull();

      await u.type(box(), 'tiếp{Enter}');
      await screen.findByText('tiếp nhé');
      expect(calls('/chat')[0]).toMatchObject({ modelId: B.id });
    });

    it('a failed pick says so and can be tried again', async () => {
      server.pick.push(lost, () => json({ messageId: 'l' }));
      const { user: u } = setup();
      await answered(u);
      await u.click(pickIn('l')!);
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(t.pickFailed));
      await u.click(pickIn('l')!);
      expect(
        await screen.findByRole('button', { name: 'Xem câu của Model B' }),
      ).toBeInTheDocument();
    });

    it('picked in another tab: shows the stored choice', async () => {
      server.pick.push(() => json({ code: 'CONVERSATION_CHANGED' }, 409));
      server.read = () => json({ messages: [user('u1'), ...pair('l')], olderCursor: null });
      const { user: u } = setup([user('u1'), ...pair()]);
      await u.click(pickIn('r')!);
      expect(
        await screen.findByRole('button', { name: 'Xem câu của Model B' }),
      ).toBeInTheDocument();
      expect(screen.getByText('câu l')).toBeInTheDocument();
      expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
      expect(box()).not.toHaveAttribute('readonly');
    });

    it('refused as not pickable: shows what is stored, so the composer can open again', async () => {
      server.pick.push(
        () => json({ code: 'VALIDATION_FAILED', fields: { messageId: 'REQUIRED' } }, 400),
        () => json({ messageId: 'l' }),
      );
      const [l, r] = pair();
      server.read = () =>
        json({ messages: [user('u1'), l, { ...r, parts: [] }], olderCursor: null });
      const { user: u } = setup([user('u1'), ...pair()]);
      await u.click(pickIn('r')!);
      await waitFor(() => expect(pickIn('r')).toBeNull());
      expect(toast.error).toHaveBeenCalledWith(t.pickFailed);
      await u.click(pickIn('l')!);
      await waitFor(() => expect(box()).not.toHaveAttribute('readonly'));
    });

    it('the conversation is gone', async () => {
      server.pick.push(() => json({ code: 'NOT_FOUND' }, 404));
      server.read = () => json({ code: 'NOT_FOUND' }, 404);
      const { user: u } = setup([user('u1'), ...pair()]);
      await u.click(pickIn('r')!);
      expect(await screen.findByText(t.goneTitle)).toBeInTheDocument();
    });

    it.each(['l', 'r'] as const)(
      'regenerate on the picked answer (%s) replaces the pair',
      async (id) => {
        server.chat.push(() => chatStream('câu mới'));
        const { user: u } = setup([user('u1'), ...pair(id)]);
        await u.click(button(t.regenerate));
        expect(await screen.findByText('câu mới')).toBeInTheDocument();
        expect(screen.queryByText('câu l')).toBeNull();
        expect(screen.queryByText('câu r')).toBeNull();
        expect(screen.queryByRole('button', { name: /Xem câu của/ })).toBeNull();
        expect(calls('/chat')[0]).toMatchObject({ trigger: 'regenerate-message' });
      },
    );
  });

  describe('"Gửi bằng model khác" with compare on', () => {
    const failed = (): ChatMessage[] => [
      user('u1'),
      {
        ...reply('a1'),
        metadata: { modelId: A.id, status: 'error', errorCode: 'PROVIDER_TIMEOUT' },
      },
    ];

    it('goes back to one model, opens its picker and resends with the choice', async () => {
      server.chat.push(() => chatStream('đáp thường'));
      const { user: u } = setup(failed());
      await turnOn(u);
      await u.click(button(t.switchModel));
      await u.click(await screen.findByRole('menuitemradio', { name: /Model B/ }));
      await screen.findByText('đáp thường');
      expect(screen.queryByRole('button', { name: t.compareOff })).toBeNull();
      expect(calls('/chat')).toEqual([expect.objectContaining({ modelId: B.id })]);
    });

    it('closed without a choice: a later pick sends nothing', async () => {
      server.pick.push(() => json({ messageId: 'r' }));
      const { user: u } = setup(failed());
      await turnOn(u);
      await u.click(button(t.switchModel));
      await screen.findByRole('menuitemradio', { name: /Model B/ });
      await u.keyboard('{Escape}');
      await answered(u);
      await u.click(pickIn('r')!);
      await screen.findByRole('button', { name: 'Xem câu của Model A' });
      expect(button(/^Model B/)).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 20));
      expect(calls('/chat')).toEqual([]);
      expect(screen.getByText('câu r')).toBeInTheDocument();
    });

    it('sends nothing when the model changes only because the list did', async () => {
      const { user: u } = setup(failed());
      await turnOn(u);
      await u.click(button(t.switchModel));
      await screen.findByRole('menuitemradio', { name: /Model B/ });
      modelsState.models = [B, C];
      await u.keyboard('{ArrowDown}');
      await act(async () => stopChat('nothing'));
      await u.keyboard('{Escape}');
      expect(await screen.findByRole('button', { name: /^Model B/ })).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 20));
      expect(calls('/chat')).toEqual([]);
    });
  });

  describe('leaving the page', () => {
    const signalOf = (path: string) =>
      (fetchMock.mock.calls.find((c) => String(c[0]).endsWith(path))![1] as RequestInit).signal!;

    it('before the server answered: stops, and leaves the address bar alone', async () => {
      const replaceState = vi.spyOn(window.history, 'replaceState');
      let respond!: (res: Response) => void;
      // Answers although it was aborted: the response was already on its way.
      server.compare.push(() => new Promise<Response>((r) => (respond = r)));
      const { user: u, unmount, onConversationActivity, onStreamEnd } = setup();
      await turnOn(u);
      await u.type(box(), 'hỏi gì{Enter}');
      expect(signalOf('/chat/compare').aborted).toBe(false);
      unmount();
      expect(signalOf('/chat/compare').aborted).toBe(true);
      respond(new Response('', { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
      expect(replaceState).not.toHaveBeenCalled();
      expect(onConversationActivity).not.toHaveBeenCalled();
      // The question may be stored: the history list looks again, as after a normal chat.
      expect(onStreamEnd).toHaveBeenCalledTimes(1);
    });

    it('while the answers run: stops both', async () => {
      const replaceState = vi.spyOn(window.history, 'replaceState');
      const { user: u, unmount } = setup();
      const stream = await ask(u);
      await stream.send(START, delta(0, 'dở'));
      expect(replaceState).toHaveBeenCalledTimes(1);
      unmount();
      expect(signalOf('/chat/compare').aborted).toBe(true);
      await new Promise((r) => setTimeout(r, 20));
      expect(replaceState).toHaveBeenCalledTimes(1);
    });

    it('while a refusal is being handled: says nothing on the next page', async () => {
      let read!: (res: Response) => void;
      server.compare.push(() => json({ code: 'COMPARE_PENDING' }, 409));
      server.read = () => new Promise<Response>((r) => (read = r));
      const { user: u, unmount } = setup([user('u1'), reply('a1')]);
      await turnOn(u);
      await u.type(box(), 'hỏi gì{Enter}');
      await waitFor(() => expect(read).toBeDefined());
      unmount();
      read(json({ messages: [user('u1'), ...pair()], olderCursor: null }));
      await new Promise((r) => setTimeout(r, 20));
      expect(toast).not.toHaveBeenCalled();
    });

    it('while a pick is on its way: a failure says nothing on the next page', async () => {
      let refuse!: (err: Error) => void;
      server.pick.push(() => new Promise<Response>((_, reject) => (refuse = reject)));
      const { user: u, unmount } = setup([user('u1'), ...pair()]);
      await u.click(pickIn('l')!);
      unmount();
      refuse(new TypeError('Failed to fetch'));
      await new Promise((r) => setTimeout(r, 20));
      expect(toast.error).not.toHaveBeenCalled();
    });
  });

  describe('stopping', () => {
    it('ends both; the finished side and the cut one can be picked', async () => {
      const { user: u } = setup();
      const stream = await ask(u);
      await stream.send(START, delta(0, 'xong'), end(0), delta(1, 'dở'));
      await u.click(button(t.stop));
      await waitFor(() => expect(pickIn('l')).toBeEnabled());
      expect(pickIn('r')).toBeEnabled();
      expect(within(column('r')).getByText(t.stopped)).toBeInTheDocument();
      expect(within(column('l')).queryByText(t.stopped)).toBeNull();
    });

    it('a side without any text cannot be picked', async () => {
      const { user: u } = setup();
      const stream = await ask(u);
      await stream.send(START, delta(0, 'dở'));
      await u.click(button(t.stop));
      await waitFor(() => expect(pickIn('l')).toBeEnabled());
      expect(pickIn('r')).toBeNull();
    });

    it('before any text: the question can be asked again with both models', async () => {
      const { user: u } = setup();
      const stream = await ask(u);
      await stream.send(START);
      await u.click(button(t.stop));
      const retry = await screen.findByRole('button', { name: t.retry });
      expect(screen.getByText(t.stopped)).toBeInTheDocument();
      expect(box()).not.toHaveAttribute('readonly');
      server.compare.push(live().respond);
      await u.click(retry);
      const [first, second] = calls('/chat/compare');
      expect(second).toEqual({ ...first, isNew: false });
    });

    it('deleting the conversation from the sidebar stops it', async () => {
      const { id, user: u } = setup();
      const stream = await ask(u);
      await stream.send(START, delta(0, 'dở'));
      await act(async () => stopChat(id));
      await waitFor(() => expect(screen.queryByRole('button', { name: t.stop })).toBeNull());
    });
  });

  describe('without an answer', () => {
    it('both failed: both errors and one way to ask both again', async () => {
      const { user: u } = setup();
      const stream = await ask(u);
      await stream.send(START, fail(0), fail(1), DONE);
      await stream.close();
      expect(screen.getAllByRole('alert')).toHaveLength(2);
      expect(box()).not.toHaveAttribute('readonly');
      const again = live();
      server.compare.push(again.respond);
      await u.click(button(t.retry));
      const [first, second] = calls('/chat/compare');
      expect(second).toEqual({ ...first, isNew: false });
      await again.send(START, delta(0, 'được'), end(0), fail(1), DONE);
      await again.close();
      expect(pickIn('l')).toBeEnabled();
      expect(screen.getAllByText('hỏi gì')).toHaveLength(1);
    });

    it('something else can be asked instead, with one model', async () => {
      server.chat.push(() => chatStream('đáp thường'));
      const { user: u } = setup();
      const stream = await ask(u);
      await stream.send(START, fail(0), fail(1), DONE);
      await stream.close();
      await u.click(button(t.compareOff));
      await u.type(box(), 'câu khác{Enter}');
      await screen.findByText('đáp thường');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each(['before', 'after'])('the request is lost %s the first event', async (when) => {
      const { user: u } = setup();
      if (when === 'before') {
        server.compare.push(lost);
        await turnOn(u);
        await u.type(box(), 'hỏi gì{Enter}');
      } else {
        const stream = await ask(u);
        await stream.send(START, delta(0, 'dở'));
        await stream.lose();
        expect(screen.getByText('dở')).toBeInTheDocument();
        expect(pickIn('l')).toBeNull();
      }
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(messages.errors.NETWORK);
      // It did get there: the retry is refused, and what is stored is shown.
      server.compare.push(() => json({ code: 'COMPARE_PENDING' }, 409));
      const { message } = calls('/chat/compare')[0];
      server.read = () => json({ messages: [message, ...pair()], olderCursor: null });
      await u.click(within(alert).getByRole('button', { name: t.retry }));
      await waitFor(() => expect(pickIn('l')).toBeEnabled());
      expect(calls('/chat/compare')[1].message).toEqual(message);
      expect(screen.getAllByText('hỏi gì')).toHaveLength(1);
      expect(toast).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('a stream that ends without "done" counts as lost', async () => {
      const { user: u } = setup();
      const stream = await ask(u);
      await stream.send(START, delta(0, 'a'), end(0), delta(1, 'b'), end(1));
      await stream.close();
      expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.NETWORK);
      expect(pickIn('l')).toBeNull();
    });
  });

  describe('a pair that already waits', () => {
    it('is shown after a reload, with the composer locked', () => {
      setup([user('u1'), ...pair()]);
      expect(pickIn('l')).toBeEnabled();
      expect(pickIn('r')).toBeEnabled();
      expect(box()).toHaveAttribute('placeholder', t.pickFirst);
      expect(screen.queryByRole('button', { name: t.regenerate })).toBeNull();
      expect(button(t.add)).toBeDisabled();
    });

    it('made in another tab: a message sent here comes back to the box', async () => {
      server.chat.push(() => json({ code: 'COMPARE_PENDING' }, 409));
      server.read = () =>
        json({ messages: [user('u1'), reply('a1'), user('u2'), ...pair()], olderCursor: null });
      server.pick.push(() => json({ messageId: 'l' }));
      const { user: u } = setup([user('u1'), reply('a1')]);
      await u.type(box(), 'chữ đã gõ{Enter}');
      await waitFor(() => expect(pickIn('l')).toBeEnabled());
      expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
      expect(screen.queryByText('chữ đã gõ')).toBeNull();
      await u.click(pickIn('l')!);
      await waitFor(() => expect(box()).toHaveValue('chữ đã gõ'));
    });

    it('made in another tab: a comparison asked here comes back to the box too', async () => {
      server.compare.push(() => json({ code: 'COMPARE_PENDING' }, 409));
      server.read = () => json({ messages: [user('u1'), ...pair()], olderCursor: null });
      server.pick.push(() => json({ messageId: 'l' }));
      const { user: u } = setup([user('u1'), reply('a1')]);
      await turnOn(u);
      await u.type(box(), 'chữ đã gõ{Enter}');
      await waitFor(() => expect(pickIn('l')).toBeEnabled());
      expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
      await u.click(pickIn('l')!);
      await waitFor(() => expect(box()).toHaveValue('chữ đã gõ'));
    });

    it('an earlier message can still be edited, with one model, and names both answers', async () => {
      server.chat.push(() => chatStream('câu mới'));
      const { user: u } = setup([user('u1'), ...pair()]);
      await u.click(within(rowOf('hỏi u1')).getByRole('button', { name: t.edit }));
      expect(screen.getByText('2 tin phía sau sẽ bị xoá và hỏi lại.')).toBeInTheDocument();
      await u.type(screen.getByRole('textbox', { name: t.edit }), ' sửa{Enter}');
      await screen.findByText('câu mới');
      expect(calls('/chat')[0]).toMatchObject({ replaceFrom: 'u1', removes: ['l', 'r'] });
      expect(box()).not.toHaveAttribute('readonly');
    });
  });

  it('an edit asks one model although compare is on', async () => {
    server.chat.push(() => chatStream('câu mới'));
    const { user: u } = setup([user('u1'), reply('a1')]);
    await turnOn(u);
    await u.click(within(rowOf('hỏi u1')).getByRole('button', { name: t.edit }));
    await u.type(screen.getByRole('textbox', { name: t.edit }), ' sửa{Enter}');
    await screen.findByText('câu mới');
    expect(calls('/chat/compare')).toEqual([]);
    expect(calls('/chat')[0]).toMatchObject({ modelId: A.id, replaceFrom: 'u1' });
  });

  it('a skill goes along, and the text comes back when the skill is gone', async () => {
    const skill = { id: 's1', name: 'dich', description: 'd', instructions: 'i' };
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/skills')
        ? json({ skills: [skill] })
        : json({ code: 'VALIDATION_FAILED', fields: { skillId: 'SKILL_NOT_FOUND' } }, 400),
    );
    const { user: u } = setup();
    await turnOn(u);
    await u.type(box(), '/di');
    await screen.findByRole('option', { name: /dich/ });
    await u.type(box(), '{Enter}câu này{Enter}');
    expect(calls('/chat/compare')[0]).toMatchObject({ skillId: 's1' });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(messages.errors.SKILL_NOT_FOUND));
    await waitFor(() => expect(box()).toHaveValue('câu này'));
    // Compare stays on: only the skill was the problem.
    expect(button(t.compareOff)).toBeInTheDocument();
  });

  it('takes a picked skill of an app off when it is turned on, and offers none', async () => {
    plugins = [notionInstalled({ skills: [{ id: 'notion:tom-tat', description: 'd' }] })];
    const { user: u } = setup();
    await u.type(box(), '/tom');
    await screen.findByRole('option', { name: /notion:tom-tat/ });
    await u.type(box(), '{Enter}');
    const chip = () => screen.queryByRole('button', { name: 'Bỏ skill /notion:tom-tat' });
    expect(chip()).toBeInTheDocument();
    await turnOn(u);
    expect(chip()).toBeNull();
    await u.type(box(), '/');
    await screen.findByRole('option', { name: messages.skills.createNew });
    expect(screen.queryByRole('option', { name: /notion/ })).toBeNull();
    await u.clear(box());
    server.compare.push(live().respond);
    await u.type(box(), 'câu này{Enter}');
    expect(calls('/chat/compare')[0]).not.toHaveProperty('skillId');
  });

  it('busy in another tab: can be asked again', async () => {
    server.compare.push(() => json({ code: 'CHAT_BUSY' }, 409));
    const { user: u } = setup([user('u1'), reply('a1')]);
    await turnOn(u);
    await u.type(box(), 'hỏi gì{Enter}');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(messages.errors.CHAT_BUSY);
    expect(within(alert).getByRole('button', { name: t.retry })).toBeInTheDocument();
  });

  it('a conversation that ends in a question offers to answer it', async () => {
    server.chat.push(() => chatStream('đáp'));
    const { user: u } = setup([user('u1'), reply('a1'), user('u2')]);
    expect(screen.getByText(t.unanswered)).toBeInTheDocument();
    await u.click(button(t.retry));
    await screen.findByText('đáp');
    expect(screen.queryByText(t.unanswered)).toBeNull();
    expect(calls('/chat')[0]).toMatchObject({
      trigger: 'submit-message',
      modelId: A.id,
      message: { id: 'u2' },
    });
  });
});
