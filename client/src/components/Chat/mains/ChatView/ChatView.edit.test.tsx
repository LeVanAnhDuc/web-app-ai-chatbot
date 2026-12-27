import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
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
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { ChatView } from './index';
import { withUsage } from '@/test/chat';
import { notionInstalled } from '@/test/plugins';

const fetchMock = vi.fn();
const t = messages.chat;

let reportNear = () => {};
class FakeObserver {
  constructor(cb: IntersectionObserverCallback) {
    reportNear = () =>
      cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
  }
  observe() {}
  disconnect() {}
}

const user = (id: string): ChatMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: `hỏi ${id}` }],
});
const reply = (id: string): ChatMessage => ({
  id,
  role: 'assistant',
  parts: [{ type: 'text', text: `đáp ${id}` }],
  metadata: { modelId: MODEL.id, status: 'complete' },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function streamResponse(text: string): Response {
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
/** Answers `/chat` with `answers` in turn and any page of older messages with u1, a1. */
function serve(...answers: (() => Response | Promise<Response>)[]) {
  fetchMock.mockImplementation(async (url: string) =>
    url.endsWith('/chat')
      ? answers.shift()!()
      : json({ messages: [user('u1'), reply('a1')], olderCursor: null }),
  );
}
const lost = () => Promise.reject(new TypeError('Failed to fetch'));

beforeEach(() => {
  fetchMock.mockReset();
  toast.mockReset();
  toast.error.mockReset();
  vi.stubGlobal('fetch', withUsage(fetchMock));
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(
  cursor: string | null = null,
  initial = [user('u2'), reply('a2'), user('u3'), reply('a3')],
) {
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
type U = ReturnType<typeof userEvent.setup>;

const row = (text: string) => screen.getByText(text).closest<HTMLElement>('[data-message-row]')!;
const editButton = (text: string) => within(row(text)).getByRole('button', { name: t.edit });
const editBox = () => screen.getByRole('textbox', { name: t.edit });
const texts = () =>
  screen.getAllByRole('article').map((a) => a.textContent!.match(/(hỏi|đáp) \w\d|mới(-đáp)?/)?.[0]);
const chatBodies = () =>
  fetchMock.mock.calls
    .filter((c) => String(c[0]).endsWith('/chat'))
    .map((c) => JSON.parse((c[1] as RequestInit).body as string));

async function edit(u: U, text: string, next: string) {
  await u.click(editButton(text));
  await u.clear(editBox());
  await u.type(editBox(), `${next}{Enter}`);
}

describe('ChatView: editing a sent message', () => {
  it('has copy and edit under every user message, always visible without hover', () => {
    setup();
    const actions = editButton('hỏi u2').parentElement!;
    expect(within(actions).getByRole('button', { name: t.copy })).toBeInTheDocument();
    expect(actions.className).toContain('[@media(hover:none)]:opacity-100');
    expect(actions.className).toContain('focus-within:opacity-100');
  });

  it('dims what follows while editing, and Esc or "Huỷ" gives focus back to the button', async () => {
    const { user: u } = setup();
    await u.click(editButton('hỏi u2'));
    expect(editBox()).toHaveValue('hỏi u2');
    expect(screen.getByText('3 tin phía sau sẽ bị xoá và hỏi lại.')).toBeInTheDocument();
    expect(row('đáp a2').className).toContain('opacity-40');
    expect(row('đáp a3').className).toContain('opacity-40');

    await u.keyboard('{Escape}');
    expect(editButton('hỏi u2')).toHaveFocus();
    expect(row('đáp a2').className).not.toContain('opacity-40');

    await u.click(editButton('hỏi u2'));
    await u.click(screen.getByRole('button', { name: t.editCancel }));
    expect(editButton('hỏi u2')).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('replaces the message and drops what followed, under a new id', async () => {
    serve(() => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await screen.findByText('mới-đáp');
    expect(texts()).toEqual(['hỏi u2', 'đáp a2', 'mới', 'mới-đáp']);
    const [body] = chatBodies();
    expect(body).toMatchObject({
      trigger: 'submit-message',
      isNew: false,
      replaceFrom: 'u3',
      removes: ['a3'],
      message: { parts: [{ type: 'text', text: 'mới' }] },
    });
    expect(body.message.id).not.toBe('u3');
  });

  it('counts and drops across the older pages and the live list', async () => {
    serve(() => streamResponse('mới-đáp'));
    const { user: u } = setup('c1');
    act(() => reportNear());
    await screen.findByText('hỏi u1');
    await u.click(editButton('hỏi u1'));
    expect(screen.getByText('5 tin phía sau sẽ bị xoá và hỏi lại.')).toBeInTheDocument();
    await u.clear(editBox());
    await u.type(editBox(), 'mới{Enter}');
    await screen.findByText('mới-đáp');
    expect(texts()).toEqual(['mới', 'mới-đáp']);
    expect(chatBodies()[0]).toMatchObject({
      replaceFrom: 'u1',
      removes: ['a1', 'u2', 'a2', 'u3', 'a3'],
    });
  });

  it('forgets the edit once accepted: the next message replaces nothing', async () => {
    serve(
      () => streamResponse('mới-1'),
      () => streamResponse('mới-2'),
    );
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'sửa');
    await screen.findByText('mới-1');
    await u.type(screen.getByRole('textbox', { name: t.composerLabel }), 'tiếp{Enter}');
    await screen.findByText('mới-2');
    expect(chatBodies()[1]).not.toHaveProperty('replaceFrom');
    // A message answered here can be edited in turn.
    expect(editButton('sửa')).toBeEnabled();
  });

  it('cannot edit while an answer is running', async () => {
    serve(() => new Promise(() => {}));
    const { user: u } = setup();
    await u.type(screen.getByRole('textbox', { name: t.composerLabel }), 'tiếp{Enter}');
    await waitFor(() => expect(editButton('hỏi u2')).toBeDisabled());
  });

  it('a lost request is retried with the same id and the same target', async () => {
    serve(lost, () => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(messages.errors.NETWORK);
    // It may never have reached the server, so there is nothing to edit yet.
    expect(editButton('mới')).toBeDisabled();
    await u.click(within(alert).getByRole('button', { name: t.retry }));
    await screen.findByText('mới-đáp');
    const [first, second] = chatBodies();
    expect(second).toEqual(first);
    expect(texts()).toEqual(['hỏi u2', 'đáp a2', 'mới', 'mới-đáp']);
  });

  it('typing something new after a lost edit still replaces the old messages', async () => {
    serve(lost, () => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await screen.findByRole('alert');
    await u.type(screen.getByRole('textbox', { name: t.composerLabel }), 'khác{Enter}');
    await screen.findByText('mới-đáp');
    expect(chatBodies()[1].replaceFrom).toBe('u3');
  });

  it.each([
    [409, { code: 'CHAT_BUSY' }, messages.errors.CHAT_BUSY],
    [
      400,
      { code: 'VALIDATION_FAILED', fields: { modelId: 'MODEL_UNAVAILABLE' } },
      messages.errors.MODEL_UNAVAILABLE,
    ],
  ])('a refusal (%i) puts everything back and keeps the typed text', async (status, body, text) => {
    serve(
      () => json(body, status),
      () => streamResponse('mới-đáp'),
    );
    const { user: u } = setup('c1');
    act(() => reportNear());
    await screen.findByText('hỏi u1');
    await edit(u, 'hỏi u1', 'mới');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(text));
    expect(editBox()).toHaveValue('mới');
    expect(screen.queryByRole('alert')).toBeNull();
    await u.keyboard('{Escape}');
    expect(texts()).toEqual(['hỏi u1', 'đáp a1', 'hỏi u2', 'đáp a2', 'hỏi u3', 'đáp a3']);
    // Nothing is left over: a plain message replaces nothing.
    await u.type(screen.getByRole('textbox', { name: t.composerLabel }), 'tiếp{Enter}');
    await screen.findByText('mới-đáp');
    expect(chatBodies()[1]).not.toHaveProperty('replaceFrom');
  });

  it('a busy answer to a retry keeps the edit: the first try may have gone through', async () => {
    serve(lost, () => json({ code: 'CHAT_BUSY' }, 409));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await u.click(within(await screen.findByRole('alert')).getByRole('button', { name: t.retry }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(messages.errors.CHAT_BUSY),
    );
    expect(texts()).toEqual(['hỏi u2', 'đáp a2', 'mới']);
  });

  it('a target that is gone shows what is stored now instead of "conversation gone"', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/chat')
        ? json({ code: 'NOT_FOUND' }, 404)
        : json({ messages: [user('u9'), reply('a9')], olderCursor: null }),
    );
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await screen.findByText('hỏi u9');
    expect(texts()).toEqual(['hỏi u9', 'đáp a9']);
    expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
  });

  it('says the conversation is gone when it really is', async () => {
    fetchMock.mockImplementation(async () => json({ code: 'NOT_FOUND' }, 404));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    expect(await screen.findByText(t.goneTitle)).toBeInTheDocument();
  });

  const conflict = () => json({ code: 'CONVERSATION_CHANGED' }, 409);
  /** `/chat` answers in turn; reading the conversation gives `stored`. */
  function serveStored(stored: ChatMessage[], ...answers: (() => Response | Promise<Response>)[]) {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/chat') ? answers.shift()!() : json({ messages: stored, olderCursor: null }),
    );
  }
  const composer = () => screen.getByRole('textbox', { name: t.composerLabel });
  const BASE = [user('u2'), reply('a2'), user('u3'), reply('a3')];

  it('changed elsewhere: shows what is stored and reopens the box with the typed text', async () => {
    serveStored([...BASE, user('u4'), reply('a4')], conflict, () => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await waitFor(() => expect(toast).toHaveBeenCalledWith(t.changedElsewhere));
    expect(screen.getByText('hỏi u4')).toBeInTheDocument();
    expect(editBox()).toHaveValue('mới');
    expect(editBox()).toHaveFocus();
    // The count is right now, and the next try names the new messages too.
    expect(screen.getByText('3 tin phía sau sẽ bị xoá và hỏi lại.')).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[1][0])).toContain('?around=u3');
    await u.type(editBox(), '{Enter}');
    await screen.findByText('mới-đáp');
    expect(chatBodies()[1]).toMatchObject({ replaceFrom: 'u3', removes: ['a3', 'u4', 'a4'] });
  });

  it('changed elsewhere and the message is gone: the typed text goes to the composer', async () => {
    serveStored([user('u9'), reply('a9')], () => json({ code: 'NOT_FOUND' }, 404));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await waitFor(() => expect(composer()).toHaveValue('mới'));
    expect(composer()).toHaveFocus();
    expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
  });

  it('a retry names the same messages to remove as the first try', async () => {
    serve(lost, lost, () => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await edit(u, 'hỏi u2', 'mới');
    await u.click(within(await screen.findByRole('alert')).getByRole('button', { name: t.retry }));
    await waitFor(() => expect(chatBodies()).toHaveLength(2));
    await screen.findByRole('alert');
    await u.type(composer(), 'khác{Enter}');
    await screen.findByText('mới-đáp');
    expect(chatBodies().map((b) => b.removes)).toEqual(Array(3).fill(['a2', 'u3', 'a3']));
  });

  it('also names a message the server never confirmed', async () => {
    serve(lost, () => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await u.type(composer(), 'tiếp{Enter}');
    await screen.findByRole('alert');
    await edit(u, 'hỏi u2', 'mới');
    await screen.findByText('mới-đáp');
    const [first, second] = chatBodies();
    expect(second.removes).toEqual(['a2', 'u3', 'a3', first.message.id]);
  });

  it('names an answer known only from the stream', async () => {
    serve(
      () => streamResponse('mới-1'),
      () => streamResponse('mới-2'),
    );
    const { user: u } = setup();
    await u.type(composer(), 'tiếp{Enter}');
    await screen.findByText('mới-1');
    await edit(u, 'hỏi u2', 'mới');
    await screen.findByText('mới-2');
    const [first, second] = chatBodies();
    expect(second.removes).toEqual(['a2', 'u3', 'a3', first.message.id, 'r-mới-1']);
  });

  it('sends a new message after all when the unconfirmed edit turns out to be stored', async () => {
    let stored: ChatMessage[] = [];
    const answers = [lost, () => json({ code: 'NOT_FOUND' }, 404), () => streamResponse('mới-đáp')];
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/chat') ? answers.shift()!() : json({ messages: stored, olderCursor: null }),
    );
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await screen.findByRole('alert');
    const n1 = { ...user('n1'), id: chatBodies()[0].message.id };
    stored = [user('u2'), reply('a2'), n1, reply('a8')];
    await u.type(composer(), 'khác{Enter}');
    await screen.findByText('mới-đáp');
    const last = chatBodies()[2];
    expect(last.message.parts).toEqual([{ type: 'text', text: 'khác' }]);
    expect(last).not.toHaveProperty('replaceFrom');
    expect(last).not.toHaveProperty('removes');
    expect(screen.getByText('khác')).toBeInTheDocument();
    expect(screen.getByText('đáp a8')).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(editButton('khác')).toBeEnabled();
  });

  it('gives back both texts when an unconfirmed edit and a later message meet a change', async () => {
    serveStored([...BASE, user('u4'), reply('a4')], lost, conflict);
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await screen.findByRole('alert');
    await u.type(composer(), 'khác{Enter}');
    await waitFor(() => expect(editBox()).toHaveValue('mới'));
    expect(composer()).toHaveValue('khác');
    expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
  });

  it('an edit after an unconfirmed one also names what that one removes', async () => {
    serve(lost, () => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await screen.findByRole('alert');
    await edit(u, 'hỏi u2', 'khác');
    await screen.findByText('mới-đáp');
    const [first, second] = chatBodies();
    expect(second.replaceFrom).toBe('u2');
    expect([...second.removes].sort()).toEqual(['a2', 'u3', 'a3', first.message.id].sort());
  });

  it('gives back every unsent text when two edits in a row end in a conflict', async () => {
    serveStored([...BASE, user('u4'), reply('a4')], lost, lost, conflict);
    const { user: u } = setup();
    await u.type(composer(), 'chưa gửi{Enter}');
    await screen.findByRole('alert');
    await edit(u, 'hỏi u3', 'một');
    await waitFor(() => expect(chatBodies()).toHaveLength(2));
    await screen.findByRole('alert');
    await edit(u, 'hỏi u2', 'hai');
    await waitFor(() => expect(editBox()).toHaveValue('hai'));
    expect(composer()).toHaveValue('chưa gửi\n\nmột');
    expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
  });

  it('unlocks a message once the stored conversation shows it', async () => {
    let stored: ChatMessage[] = [];
    const answers = [lost, () => json({ code: 'CHAT_DUPLICATE' }, 409)];
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/chat') ? answers.shift()!() : json({ messages: stored, olderCursor: null }),
    );
    const { user: u } = setup();
    await u.type(composer(), 'hỏi z1{Enter}');
    const alert = await screen.findByRole('alert');
    expect(editButton('hỏi z1')).toBeDisabled();
    stored = [...BASE, { ...user('z1'), id: chatBodies()[0].message.id }, reply('b1')];
    await u.click(within(alert).getByRole('button', { name: t.retry }));
    await screen.findByText('đáp b1');
    expect(editButton('hỏi z1')).toBeEnabled();
  });

  it('unlocks a message stopped before confirmation once "Tạo lại" is accepted', async () => {
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) =>
          init.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
        ),
    );
    const { user: u } = setup();
    await u.type(composer(), 'hỏi z1{Enter}');
    await u.click(await screen.findByRole('button', { name: t.stop }));
    await screen.findByRole('button', { name: t.regenerate });
    expect(editButton('hỏi z1')).toBeDisabled();
    serve(() => streamResponse('mới-đáp'));
    await u.click(screen.getByRole('button', { name: t.regenerate }));
    await screen.findByText('mới-đáp');
    expect(editButton('hỏi z1')).toBeEnabled();
  });

  // Asking for a new answer would replace the previous, good one: the server's last message.
  it('"Tạo lại" under a message the server never confirmed sends that message again', async () => {
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) =>
          init.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
        ),
    );
    const { user: u } = setup();
    await u.type(composer(), 'hỏi z1{Enter}');
    await u.click(await screen.findByRole('button', { name: t.stop }));
    serve(() => streamResponse('mới-đáp'));
    await u.click(await screen.findByRole('button', { name: t.regenerate }));
    await screen.findByText('mới-đáp');
    const [first, second] = chatBodies();
    expect(second).toEqual(first);
    expect(second.trigger).toBe('submit-message');
  });

  it('moves focus to the composer after sending an edit', async () => {
    serve(() => streamResponse('mới-đáp'));
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    expect(composer()).toHaveFocus();
    await screen.findByText('mới-đáp');
    expect(composer()).toHaveFocus();
  });

  it('scrolls the opened box fully into view, and keeps it there while the content grows', async () => {
    // The row of the box is 200px high, 60px of it above the visible part.
    const resized: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resized.push(cb);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(1540);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
    const { user: u, container } = setup();
    const scroller = container.querySelector<HTMLElement>('[data-chat-scroller]')!;
    scroller.scrollTop = 1600;
    await u.click(editButton('hỏi u3'));
    expect(scroller.scrollTop).toBeLessThanOrEqual(1540);
    expect(scroller.scrollTop + 400).toBeGreaterThanOrEqual(1740);
    const at = scroller.scrollTop;
    act(() => resized.forEach((cb) => cb()));
    expect(scroller.scrollTop).toBe(at);
  });

  describe('with skills (FR-17)', () => {
    const SKILL = { id: 'sk-1', name: 'dich', description: 'd', instructions: 'i' };
    let stored: ChatMessage[] = [];
    let skills = [SKILL];
    function serveSkills(...answers: (() => Response | Promise<Response>)[]) {
      stored = [];
      skills = [SKILL];
      fetchMock.mockImplementation(async (url: string) =>
        url.endsWith('/skills')
          ? json({ skills })
          : url.endsWith('/chat')
            ? answers.shift()!()
            : json({ messages: stored, olderCursor: null }),
      );
    }
    const chip = () => screen.queryByRole('button', { name: 'Bỏ skill /dich' });
    async function sendWithSkill(u: U, text: string) {
      await u.type(composer(), '/');
      await u.click(await screen.findByRole('option', { name: /\/dich/ }));
      await u.type(composer(), `${text}{Enter}`);
    }

    it('sends the skill again when a stored edit makes a later message go out by itself', async () => {
      serveSkills(
        lost,
        () => json({ code: 'NOT_FOUND' }, 404),
        () => streamResponse('mới-đáp'),
      );
      const { user: u } = setup();
      await edit(u, 'hỏi u3', 'mới');
      await screen.findByRole('alert');
      stored = [user('u2'), reply('a2'), { ...user('n1'), id: chatBodies()[0].message.id }];
      await sendWithSkill(u, 'khác');
      await screen.findByText('mới-đáp');
      expect(chatBodies()[2]).toMatchObject({ skillId: 'sk-1' });
      expect(chatBodies()[2]).not.toHaveProperty('replaceFrom');
      expect(within(row('khác')).getByText('/dich')).toBeInTheDocument();
    });

    it('gives a text back to the composer together with its skill', async () => {
      serveSkills(lost, conflict);
      const { user: u } = setup();
      await edit(u, 'hỏi u3', 'mới');
      await screen.findByRole('alert');
      stored = [...BASE, user('u4'), reply('a4')];
      await sendWithSkill(u, 'khác');
      await waitFor(() => expect(composer()).toHaveValue('khác'));
      expect(chip()).toBeInTheDocument();
    });

    it('SKILL_NOT_FOUND after an unconfirmed edit takes back that message only', async () => {
      serveSkills(
        lost,
        () => json({ code: 'VALIDATION_FAILED', fields: { skillId: 'SKILL_NOT_FOUND' } }, 400),
        () => streamResponse('mới-đáp'),
      );
      const { user: u } = setup();
      await edit(u, 'hỏi u3', 'mới');
      await screen.findByRole('alert');
      await sendWithSkill(u, 'khác');
      await waitFor(() => expect(composer()).toHaveValue('khác'));
      expect(chip()).toBeNull();
      expect(texts().filter(Boolean)).toEqual(['hỏi u2', 'đáp a2', 'mới']);
      // The edit still waits, and there is a way to send it again.
      await u.click(await screen.findByRole('button', { name: t.regenerate }));
      await screen.findByText('mới-đáp');
      expect(chatBodies()[2]).toEqual(chatBodies()[0]);
    });

    const skilled = (id: string): ChatMessage => ({
      ...user(id),
      metadata: { skillName: 'dich' },
    });
    const WITH_SKILL = [user('u2'), reply('a2'), skilled('u3'), reply('a3')];
    const editChip = () => within(boxRow()).queryByRole('button', { name: 'Bỏ skill /dich' });
    const boxRow = () => editBox().closest<HTMLElement>('[data-message-row]')!;

    it('an edit keeps the skill of the message, not the current one of that name', async () => {
      serveSkills(() => streamResponse('mới-đáp'));
      const { user: u } = setup(null, WITH_SKILL);
      await u.click(editButton('hỏi u3'));
      expect(editChip()).toBeInTheDocument();
      await u.clear(editBox());
      await u.type(editBox(), 'mới{Enter}');
      await screen.findByText('mới-đáp');
      expect(chatBodies()[0]).toMatchObject({ replaceFrom: 'u3', keepSkill: true });
      expect(chatBodies()[0]).not.toHaveProperty('skillId');
      expect(within(row('mới')).getByText('/dich')).toBeInTheDocument();
      // And an edit of the edit still knows it.
      await u.click(editButton('mới'));
      expect(editChip()).toBeInTheDocument();
    });

    it('also right after sending, when the skill id is still known', async () => {
      serveSkills(
        () => streamResponse('mới-1'),
        () => streamResponse('mới-2'),
      );
      const { user: u } = setup();
      await sendWithSkill(u, 'khác');
      await screen.findByText('mới-1');
      await edit(u, 'khác', 'nữa');
      await screen.findByText('mới-2');
      expect(chatBodies()[1]).toMatchObject({ keepSkill: true });
      expect(chatBodies()[1]).not.toHaveProperty('skillId');
    });

    it('an edit without the chip drops the skill', async () => {
      serveSkills(() => streamResponse('mới-đáp'));
      const { user: u } = setup(null, WITH_SKILL);
      await u.click(editButton('hỏi u3'));
      await u.click(editChip()!);
      await u.clear(editBox());
      await u.type(editBox(), 'mới{Enter}');
      await screen.findByText('mới-đáp');
      expect(chatBodies()[0]).not.toHaveProperty('keepSkill');
      expect(within(row('mới')).queryByText('/dich')).toBeNull();
    });

    it.each([true, false])(
      'a refused edit opens again with the chip as it was (%s)',
      async (kept) => {
        serveSkills(() => json({ code: 'CHAT_BUSY' }, 409));
        const { user: u } = setup(null, WITH_SKILL);
        await u.click(editButton('hỏi u3'));
        if (!kept) await u.click(editChip()!);
        await u.type(editBox(), '!{Enter}');
        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        expect(editBox()).toHaveValue('hỏi u3!');
        expect(editChip() !== null).toBe(kept);
        // Cancelled: the message itself still has it.
        await u.keyboard('{Escape}');
        expect(within(row('hỏi u3')).getByText('/dich')).toBeInTheDocument();
      },
    );

    it('a conflict opens the box again with the chip', async () => {
      serveSkills(conflict);
      stored = [...WITH_SKILL, user('u4'), reply('a4')];
      const { user: u } = setup(null, WITH_SKILL);
      await edit(u, 'hỏi u3', 'mới');
      await waitFor(() => expect(editBox()).toHaveValue('mới'));
      expect(editChip()).toBeInTheDocument();
    });

    it('a message typed after an unconfirmed edit does not take over the skill', async () => {
      serveSkills(lost, () => streamResponse('mới-đáp'));
      const { user: u } = setup(null, WITH_SKILL);
      await edit(u, 'hỏi u3', 'mới');
      await screen.findByRole('alert');
      await u.type(composer(), 'khác{Enter}');
      await screen.findByText('mới-đáp');
      expect(chatBodies()[0]).toMatchObject({ keepSkill: true });
      expect(chatBodies()[1]).toMatchObject({ replaceFrom: 'u3' });
      expect(chatBodies()[1]).not.toHaveProperty('keepSkill');
    });

    it.each([true, false])(
      'the text is back before the skill list is, and the chip follows only it (kept: %s)',
      async (kept) => {
        let list!: (res: Response) => void;
        fetchMock.mockImplementation(async (url: string) =>
          url.endsWith('/skills')
            ? new Promise<Response>((resolve) => (list = resolve))
            : url.endsWith('/chat')
              ? json({ code: 'NOT_FOUND' }, 404)
              : json({ messages: [user('u9'), reply('a9')], olderCursor: null }),
        );
        const { user: u } = setup(null, WITH_SKILL);
        await edit(u, 'hỏi u3', 'mới');
        await waitFor(() => expect(composer()).toHaveValue('mới'));
        expect(chip()).toBeNull();
        if (!kept) {
          await u.clear(composer());
          await u.type(composer(), 'việc khác');
        }
        await act(async () => list(json({ skills: [SKILL] })));
        if (kept)
          expect(await screen.findByRole('button', { name: 'Bỏ skill /dich' })).toBeVisible();
        else expect(chip()).toBeNull();
      },
    );

    it.each([
      ['with the skill of that name', true],
      ['without the skill when it no longer exists', false],
    ])('the message is gone: the text goes to the composer %s', async (_, exists) => {
      serveSkills(
        () => json({ code: 'NOT_FOUND' }, 404),
        () => streamResponse('mới-đáp'),
      );
      stored = [user('u9'), reply('a9')];
      if (!exists) skills = [];
      const { user: u } = setup(null, WITH_SKILL);
      await edit(u, 'hỏi u3', 'mới');
      await waitFor(() => expect(composer()).toHaveValue('mới'));
      if (exists) await waitFor(() => expect(chip()).toBeInTheDocument());
      else expect(chip()).toBeNull();
      await u.type(composer(), '{Enter}');
      await screen.findByText('mới-đáp');
      expect(chatBodies()[1].skillId).toBe(exists ? 'sk-1' : undefined);
    });
  });

  it('a text given back after a reload has the skill of its app again', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/plugins')
        ? json({
            plugins: [notionInstalled({ skills: [{ id: 'notion:tom-tat', description: 'd' }] })],
          })
        : url.endsWith('/chat')
          ? json({ code: 'NOT_FOUND' }, 404)
          : json({ messages: [user('u9'), reply('a9')], olderCursor: null }),
    );
    const skilled = { ...user('u3'), metadata: { skillName: 'notion:tom-tat' } };
    const { user: u } = setup(null, [user('u2'), reply('a2'), skilled, reply('a3')]);
    await edit(u, 'hỏi u3', 'mới');
    await waitFor(() => expect(composer()).toHaveValue('mới'));
    expect(
      await screen.findByRole('button', { name: 'Bỏ skill /notion:tom-tat' }),
    ).toBeInTheDocument();
  });

  it('"Tạo lại" after stopping an edit the server never confirmed sends the edit again', async () => {
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) =>
          init.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
        ),
    );
    const { user: u } = setup();
    await edit(u, 'hỏi u3', 'mới');
    await u.click(await screen.findByRole('button', { name: t.stop }));
    serve(() => streamResponse('mới-đáp'));
    await u.click(await screen.findByRole('button', { name: t.regenerate }));
    await screen.findByText('mới-đáp');
    const [first, second] = chatBodies();
    expect(second).toEqual(first);
  });
});
