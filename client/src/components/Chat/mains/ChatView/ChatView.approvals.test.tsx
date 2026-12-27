import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DynamicToolUIPart } from 'ai';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode } from 'react';
import type { ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import type { ChatMessage } from '@/libs/chatTransport';

const model = (id: string): ModelInfo => ({
  id,
  provider: 'gemini',
  label: `Model ${id}`,
  descriptionKey: 'models.gemini-flash-lite.description',
});
const MODELS = [model('m1'), model('m2')];
vi.mock('@/hooks/useModels', async () => {
  const { useState } = await import('react');
  return {
    useModels: () => ({
      models: MODELS,
      voice: { listen: false, speak: false },
      status: 'ready',
      retry: vi.fn(),
    }),
    useSelectedModel: () => {
      const [id, setId] = useState('m1');
      return [MODELS.find((m) => m.id === id), setId];
    },
  };
});
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { markChanged } from '../../libs/changedConversations';
import { ChatView } from './index';
import { openStream, toolChunk, toolPart, waitingPart, withUsage, writePart } from '@/test/chat';

const t = messages.chat;
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Answer = (init: RequestInit) => Response | Promise<Response>;
/** What `/chat` and `/chat/approvals` answer, in turn. */
let chat: Answer[];
let approvals: Answer[];
let compare: Answer[];
let stored: () => Response | Promise<Response>;

beforeEach(() => {
  chat = [];
  approvals = [];
  compare = [];
  stored = () => json({}, 500);
  toast.mockReset();
  toast.error.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (url.endsWith('/chat/approvals')) return approvals.shift()!(init);
    if (url.endsWith('/chat/compare')) return compare.shift()!(init);
    if (url.endsWith('/chat')) return chat.shift()!(init);
    return stored();
  });
  vi.stubGlobal('fetch', withUsage(fetchMock));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ask: ChatMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'lưu giúp' }] };
const step = { type: 'step-start' as const };
const say = (text: string) => ({ type: 'text' as const, text });
type Meta = NonNullable<ChatMessage['metadata']>;
const answer = (parts: ChatMessage['parts'], status: Meta['status'], more: Meta = {}) => ({
  id: 'a1',
  role: 'assistant' as const,
  parts,
  metadata: { modelId: 'm1', status, ...more },
});
const waitingAnswer = (...calls: DynamicToolUIPart[]) =>
  answer([step, say('Mình sẽ tạo trang.'), ...(calls.length ? calls : [waitingPart()])], 'waiting');
const denied = (part: DynamicToolUIPart) =>
  ({
    ...part,
    state: 'output-error',
    errorText: 'The user declined',
    toolMetadata: { ...part.toolMetadata, outcome: 'denied' },
  }) as DynamicToolUIPart;

function setup(last: ChatMessage | ChatMessage[], props: object = {}) {
  const view = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ChatView
          id={crypto.randomUUID()}
          initialMessages={Array.isArray(last) ? last : [ask, last]}
          initialOlderCursor={null}
          initialTitle="T"
          isNew={false}
          {...props}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
    { wrapper: StrictMode },
  );
  return { ...view, user: userEvent.setup({ delay: null }) };
}

const start = (id = 'a1', modelId = 'm1') => ({
  type: 'start',
  messageId: id,
  messageMetadata: { modelId },
});
const text = (value: string) => [
  { type: 'text-start', id: value },
  { type: 'text-delta', id: value, delta: value },
  { type: 'text-end', id: value },
];
function stream(...chunks: object[]) {
  const s = openStream();
  s.write(...chunks, { type: 'finish' });
  s.end();
  return s.response;
}
const bodies = (end: string) =>
  fetchMock.mock.calls
    .filter((c) => String(c[0]).endsWith(end))
    .map((c) => JSON.parse(String((c[1] as RequestInit).body)));
const box = (name = 'Notion muốn tạo trang') => screen.findByRole('group', { name });
const noBox = () => expect(screen.queryByRole('button', { name: 'Cho phép' })).toBeNull();
const button = (name: string) => screen.getByRole('button', { name });
const composer = () => screen.getByRole('textbox', { name: t.composerLabel });
const regenerateButton = () => screen.queryByRole('button', { name: t.regenerate });
const stepRow = (words: string) => screen.findByRole('button', { name: words });
const tick = () => act(async () => new Promise((r) => setTimeout(r, 20)));
/** A request the server never answers; the browser ends it when it is stopped. */
const untilStopped: Answer = (init) =>
  new Promise((_, reject) =>
    init.signal!.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError'))),
  );
const NOTE = 'Nhắn tin khác thì các yêu cầu đang chờ sẽ bị từ chối.';

describe('ChatView: approving inside the answer', () => {
  it('shows the box of a stored answer, announces it and takes no focus', async () => {
    setup(waitingAnswer());
    expect(within(await box()).getByText('Kế hoạch')).toBeInTheDocument();
    expect(document.body).toHaveFocus();
    await waitFor(() =>
      expect(
        screen.getAllByRole('status').some((s) => /Notion muốn tạo trang/.test(s.textContent!)),
      ).toBe(true),
    );
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(composer()).toHaveAccessibleDescription(NOTE);
    expect(regenerateButton()).toBeNull();
  });

  it('allows a call: one request with ids only, and the same message goes on', async () => {
    const s = openStream();
    approvals = [() => s.response];
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(1));
    const [body] = bodies('/chat/approvals');
    expect(body).toMatchObject({
      messageId: 'a1',
      version: '1?',
      decisions: [{ toolCallId: 'w1', approved: true }],
    });
    expect(Object.keys(body).sort()).toEqual([
      'conversationId',
      'decisions',
      'messageId',
      'version',
    ]);
    // Before the server has said a word, and while the call runs.
    noBox();
    await stepRow('Notion · Tạo trang · đang chạy');
    const running = waitingPart({}, { outcome: undefined, approved: true });
    await act(async () => s.write(start(), toolChunk(running)));
    await stepRow('Notion · Tạo trang · đang chạy');
    await act(async () => {
      s.write(toolChunk(writePart({}, { approved: true })), ...text('Xong rồi.'));
      s.write({ type: 'finish' });
      s.end();
    });
    await stepRow('Notion · Tạo trang · bạn đã cho phép');
    expect(await screen.findByText('Xong rồi.')).toBeInTheDocument();
    expect(screen.getByText('Mình sẽ tạo trang.')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-role="assistant"]')).toHaveLength(1);
    expect(screen.queryByText(NOTE)).toBeNull();
    // It wrote: a new answer would write again.
    expect(regenerateButton()).toBeNull();
  });

  it('sends once on a double click', async () => {
    approvals = [() => new Promise(() => {})];
    const { user } = setup(waitingAnswer());
    await user.dblClick(button('Cho phép'));
    await tick();
    expect(bodies('/chat/approvals')).toHaveLength(1);
  });

  it('declines a call', async () => {
    approvals = [() => stream(start(), toolChunk(denied(waitingPart())), ...text('Vậy thôi.'))];
    const { user } = setup(waitingAnswer());
    await user.click(button('Từ chối'));
    await screen.findByText('Vậy thôi.');
    expect(bodies('/chat/approvals')[0].decisions).toEqual([{ toolCallId: 'w1', approved: false }]);
    await stepRow('Notion · Tạo trang · bạn đã từ chối');
    // Nothing was written.
    expect(regenerateButton()).toBeInTheDocument();
  });

  it('gathers the answers of several boxes, which can change until the last one', async () => {
    approvals = [() => new Promise(() => {})];
    const second = waitingPart({ toolCallId: 'w2' }, { label: 'Sửa trang' });
    const { user } = setup(waitingAnswer(waitingPart(), second));
    const first = within(await box());
    await user.click(first.getByRole('button', { name: 'Cho phép' }));
    expect(first.getByRole('button', { name: 'Cho phép' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(first.getByRole('button', { name: 'Từ chối' }));
    expect(first.getByRole('button', { name: 'Cho phép' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(bodies('/chat/approvals')).toHaveLength(0);
    const other = within(await box('Notion muốn sửa trang'));
    await user.click(other.getByRole('button', { name: 'Cho phép' }));
    await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(1));
    expect(bodies('/chat/approvals')[0].decisions).toEqual([
      { toolCallId: 'w1', approved: false },
      { toolCallId: 'w2', approved: true },
    ]);
  });

  it.each([
    [429, { code: 'QUOTA_EXCEEDED', modelIds: ['m1'] }, /hết hạn mức hôm nay của Model m1/],
    [
      400,
      { code: 'VALIDATION_FAILED', fields: { modelId: 'MODEL_UNAVAILABLE' } },
      /Model đã viết câu này hiện không dùng được/,
    ],
  ])('a refusal (%i) keeps the box and says why', async (status, body, words) => {
    approvals = [() => json(body, status), () => stream(start(), ...text('Xong.'))];
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(words);
    // Asking again, or another model, would throw the waiting answer away.
    expect(within(alert).queryByRole('button')).toBeNull();
    expect(regenerateButton()).toBeNull();
    await box();
    await user.click(button('Cho phép'));
    await screen.findByText('Xong.');
    expect(bodies('/chat/approvals')[1]).toEqual(bodies('/chat/approvals')[0]);
  });

  it('answered in another tab: loads the conversation again', async () => {
    approvals = [() => json({ code: 'APPROVAL_GONE' }, 409)];
    const done = answer(
      [step, writePart({}, { approved: true }), say('Đã tạo ở tab kia.')],
      'complete',
    );
    stored = () => json({ messages: [ask, done], olderCursor: null });
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await screen.findByText('Đã tạo ở tab kia.');
    noBox();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(toast).toHaveBeenCalledWith(t.changedElsewhere);
  });

  it('an answer that waits again shows the next box', async () => {
    const next = waitingPart({ toolCallId: 'w2' }, { label: 'Sửa trang' });
    approvals = [
      () =>
        stream(
          start(),
          toolChunk(writePart({}, { approved: true })),
          { type: 'finish-step' },
          { type: 'start-step' },
          toolChunk(next),
        ),
      () => new Promise(() => {}),
    ];
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await box('Notion muốn sửa trang');
    await user.click(button('Từ chối'));
    await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(2));
    expect(bodies('/chat/approvals')[1]).toMatchObject({
      version: '2?',
      decisions: [{ toolCallId: 'w2', approved: false }],
    });
  });

  it('no box can be answered while the answer is still being written', async () => {
    const s = openStream();
    chat = [() => s.response];
    const { user } = setup([]);
    await user.type(composer(), 'lưu{Enter}');
    await act(async () => s.write(start('a9'), { type: 'start-step' }, toolChunk(waitingPart())));
    await stepRow('Notion · Tạo trang · đang chờ bạn');
    noBox();
    await act(async () => {
      s.write({ type: 'finish' });
      s.end();
    });
    await box();
  });
});

describe('ChatView: a waiting answer that changed since the page was loaded', () => {
  it('Back shows how it went on, although its id is the same', async () => {
    const id = crypto.randomUUID();
    markChanged(id);
    const done = answer([step, writePart({}, { approved: true }), say('Đã xong.')], 'complete');
    stored = () => json({ messages: [ask, done], olderCursor: null });
    setup(waitingAnswer(), { id });
    await screen.findByText('Đã xong.');
    noBox();
  });
});

describe('ChatView: going on without deciding', () => {
  it('a new message declines what waits, and a later edit knows it', async () => {
    chat = [() => stream(start('a2'), ...text('đáp mới')), () => stream(start('a3'))];
    const { user } = setup(waitingAnswer());
    await user.type(composer(), 'thôi{Enter}');
    await screen.findByText('đáp mới');
    noBox();
    await stepRow('Notion · Tạo trang · bạn đã từ chối');
    await user.click(screen.getAllByRole('button', { name: t.edit })[0]);
    await user.type(screen.getByRole('textbox', { name: t.edit }), ' nhé{Enter}');
    await waitFor(() => expect(bodies('/chat')).toHaveLength(2));
    // Declined on the server too, so its version has no "?" any more.
    expect(bodies('/chat')[1].versions).toEqual({ a1: '1' });
  });

  const refusals: [number, object, RegExp][] = [
    [429, { code: 'QUOTA_EXCEEDED', modelIds: ['m1'] }, /hết hạn mức hôm nay của Model m1/],
    [409, { code: 'CHAT_BUSY' }, /đang trả lời ở một tab khác/],
    [400, { code: 'PLUGIN_TOO_MANY_TOOLS' }, /quá nhiều ứng dụng/],
  ];
  it.each(refusals)(
    'a refused new message (%i) declined nothing: box and text are back',
    async (status, body, words) => {
      chat = [() => json(body, status)];
      approvals = [() => new Promise(() => {})];
      const { user } = setup(waitingAnswer());
      await user.type(composer(), 'thôi{Enter}');
      await box();
      expect(toast.error.mock.calls[0][0]).toMatch(words);
      expect(composer()).toHaveValue('thôi');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByText(/bạn đã từ chối/)).toBeNull();
      expect(document.querySelectorAll('[data-role="user"]')).toHaveLength(1);
      await user.click(button('Cho phép'));
      await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(1));
      expect(bodies('/chat/approvals')[0].version).toBe('1?');
    },
  );

  it('says that a call waits while the new message is on its way', async () => {
    chat = [() => new Promise(() => {})];
    const { user } = setup(waitingAnswer());
    await user.type(composer(), 'thôi{Enter}');
    await stepRow('Notion · Tạo trang · đang chờ bạn');
    noBox();
  });

  const lostWays: [string, Answer][] = [
    ['lost', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a server error', () => json({ code: 'INTERNAL' }, 500)],
  ];
  it.each(lostWays)('%s, and the message was not stored: box and text are back', async (_, end) => {
    chat = [end];
    stored = () => json({ messages: [ask, waitingAnswer()], olderCursor: null });
    const { user } = setup(waitingAnswer());
    await user.type(composer(), 'thôi{Enter}');
    await box();
    expect(composer()).toHaveValue('thôi');
    expect(toast).toHaveBeenCalledWith(t.putBack);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  const thoi = () => ({
    id: bodies('/chat')[0].message.id,
    role: 'user' as const,
    parts: [say('thôi')],
  });

  it.each(lostWays)('%s, but the message was stored: shows it so', async (_, end) => {
    chat = [end];
    const declined = answer([step, denied(waitingPart())], 'complete');
    stored = () => json({ messages: [ask, declined, thoi()], olderCursor: null });
    const { user } = setup(waitingAnswer());
    await user.type(composer(), 'thôi{Enter}');
    await stepRow('Notion · Tạo trang · bạn đã từ chối');
    expect(await screen.findByText(t.unanswered)).toBeInTheDocument();
    expect(composer()).toHaveValue('');
    noBox();
  });

  it('lost, and nothing can be read: claims nothing, and "Thử lại" sends the same', async () => {
    chat = [lostWays[0][1], () => stream(start('a2'), ...text('đáp mới'))];
    const { user } = setup(waitingAnswer());
    await user.type(composer(), 'thôi{Enter}');
    const alert = await screen.findByRole('alert');
    await stepRow('Notion · Tạo trang · đang chờ bạn');
    await user.click(within(alert).getByRole('button', { name: t.retry }));
    await screen.findByText('đáp mới');
    expect(bodies('/chat')[1].message.id).toBe(bodies('/chat')[0].message.id);
    await stepRow('Notion · Tạo trang · bạn đã từ chối');
  });

  it('a repeated message that is refused may be stored since the first try: looks again', async () => {
    chat = [lostWays[0][1], () => json(refusals[0][1], 429)];
    const { user } = setup(waitingAnswer());
    await user.type(composer(), 'thôi{Enter}');
    const alert = await screen.findByRole('alert');
    const declined = answer([step, denied(waitingPart())], 'complete');
    stored = () => json({ messages: [ask, declined, thoi()], olderCursor: null });
    await user.click(within(alert).getByRole('button', { name: t.retry }));
    await stepRow('Notion · Tạo trang · bạn đã từ chối');
    expect(composer()).toHaveValue('');
  });

  it('stopped before the server took it: shows what is stored and keeps the text', async () => {
    chat = [untilStopped];
    stored = () => json({ messages: [ask, waitingAnswer()], olderCursor: null });
    const { user } = setup(waitingAnswer());
    await user.type(composer(), 'thôi{Enter}');
    await waitFor(() => expect(bodies('/chat')).toHaveLength(1));
    await user.click(button(t.stop));
    await box();
    expect(composer()).toHaveValue('thôi');
  });

  it('a comparison over the box that is refused or lost gives both back too', async () => {
    const answers: Answer[] = [() => json({ code: 'CHAT_BUSY' }, 409), lostWays[0][1]];
    compare = [...answers];
    stored = () => json({ messages: [ask, waitingAnswer()], olderCursor: null });
    const { user } = setup(waitingAnswer());
    await user.click(button(t.add));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(t.compare) }));
    await user.type(composer(), 'thôi{Enter}');
    await box();
    expect(toast.error).toHaveBeenCalledWith(messages.errors.CHAT_BUSY);
    expect(composer()).toHaveValue('thôi');
    await user.type(composer(), '{Enter}');
    await waitFor(() => expect(bodies('/chat/compare')).toHaveLength(2));
    await box();
    expect(composer()).toHaveValue('thôi');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an edit warns that work in other apps stays', async () => {
    const { user } = setup([
      ask,
      answer([step, writePart(), say('xong')], 'complete'),
      { id: 'u2', role: 'user', parts: [say('hỏi thêm')] },
      { ...answer([say('đáp')], 'complete'), id: 'a2' },
    ]);
    const words = /Việc đã làm ở ứng dụng khác không được hoàn tác/;
    await user.click(screen.getAllByRole('button', { name: t.edit })[0]);
    expect(screen.getByRole('textbox', { name: t.edit })).toHaveAccessibleDescription(words);
    await user.keyboard('{Escape}');
    await user.click(screen.getAllByRole('button', { name: t.edit })[1]);
    expect(screen.queryByText(words)).toBeNull();
  });
});

describe('ChatView: "Thử lại" and "Tạo lại" after tools', () => {
  const failed = () =>
    answer([step, writePart({}, { approved: true }), step, say('Đang viết d')], 'error', {
      errorCode: 'PROVIDER_UNAVAILABLE',
    });

  it('goes on in the same message from the last call', async () => {
    const s = openStream();
    chat = [() => s.response];
    const { user } = setup(failed());
    await user.click(button(t.retry));
    await waitFor(() => expect(bodies('/chat')).toHaveLength(1));
    expect(bodies('/chat')[0]).toMatchObject({
      trigger: 'regenerate-message',
      answerId: 'a1',
      answerVersion: '1',
      continues: true,
      modelId: 'm1',
    });
    expect(bodies('/chat')[0]).not.toHaveProperty('message');
    expect(screen.queryByText('Đang viết d')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await stepRow('Notion · Tạo trang · bạn đã cho phép');
    await act(async () => {
      s.write(start(), ...text('Viết lại xong.'), { type: 'finish' });
      s.end();
    });
    await screen.findByText('Viết lại xong.');
    expect(document.querySelectorAll('[data-role="assistant"]')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('also with another model', async () => {
    chat = [() => stream(start('a1', 'm2'), ...text('Xong.'))];
    const { user } = setup(failed());
    await user.click(button(t.switchModel));
    await user.click(await screen.findByRole('menuitemradio', { name: /Model m2/ }));
    await screen.findByText('Xong.');
    expect(bodies('/chat')[0]).toMatchObject({ continues: true, answerId: 'a1', modelId: 'm2' });
    expect(screen.getByText('Model m2 · Gemini')).toBeInTheDocument();
  });

  it('a stopped answer with a finished step offers "Thử lại", not a new answer', () => {
    setup(answer([step, toolPart()], 'stopped'));
    expect(button(t.retry)).toBeInTheDocument();
    expect(regenerateButton()).toBeNull();
  });

  it('puts the old text back when going on brought nothing new', async () => {
    chat = [
      () => stream(start(), { type: 'error', errorText: 'PROVIDER_TIMEOUT' }),
      () => stream(start(), ...text('Xong.')),
    ];
    const { user } = setup(failed());
    await user.click(button(t.retry));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/quá lâu/));
    expect(await screen.findByText('Đang viết d')).toBeInTheDocument();
    await user.click(button(t.retry));
    await screen.findByText('Xong.');
    expect(bodies('/chat')[1]).toMatchObject({ continues: true, answerVersion: '1' });
  });

  it('keeps what going on brought before it failed, and goes on from there', async () => {
    const read = toolPart({ toolCallId: 'r2' });
    chat = [
      () =>
        stream(
          start(),
          { type: 'start-step' },
          toolChunk({ ...read, state: 'input-available' } as DynamicToolUIPart),
          toolChunk(read),
          { type: 'error', errorText: 'PROVIDER_TIMEOUT' },
        ),
      () => stream(start(), ...text('Xong.')),
    ];
    const { user } = setup(failed());
    await user.click(button(t.retry));
    await screen.findByRole('alert');
    await stepRow('DeepWiki · Hỏi về repo');
    expect(screen.queryByText('Đang viết d')).toBeNull();
    await user.click(button(t.retry));
    await screen.findByText('Xong.');
    expect(bodies('/chat')[1]).toMatchObject({ continues: true, answerVersion: '2' });
  });

  it('a new answer names the one it replaces', async () => {
    chat = [() => stream(start('a2'), ...text('khác'))];
    const { user } = setup(answer([step, toolPart(), say('đáp')], 'complete'));
    await user.click(button(t.regenerate));
    await screen.findByText('khác');
    expect(bodies('/chat')[0]).toMatchObject({ answerId: 'a1', answerVersion: '1' });
    expect(bodies('/chat')[0]).not.toHaveProperty('continues');
  });

  it('loads the conversation again when the answer changed elsewhere', async () => {
    chat = [() => json({ code: 'CONVERSATION_CHANGED' }, 409)];
    stored = () => json({ messages: [ask, waitingAnswer()], olderCursor: null });
    const { user } = setup(failed());
    await user.click(button(t.retry));
    await box();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ChatView: stopping while a tool runs', () => {
  const running = waitingPart({}, { outcome: undefined, approved: true });
  const unknown = 'Notion · Tạo trang · Không rõ đã chạy xong chưa';

  it('an approved write is of unknown outcome, and "Thử lại" goes on after it', async () => {
    const s = openStream();
    approvals = [() => s.response];
    chat = [() => stream(start(), ...text('Mình không chắc.'))];
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await act(async () => s.write(start(), toolChunk(running)));
    await user.click(button(t.stop));
    await stepRow(unknown);
    expect(regenerateButton()).toBeNull();
    await user.click(button(t.retry));
    await screen.findByText('Mình không chắc.');
    await stepRow(unknown);
    expect(bodies('/chat')[0]).toMatchObject({ continues: true, answerVersion: '1' });
  });

  it('so is one whose connection was lost', async () => {
    const s = openStream();
    approvals = [() => s.response];
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await act(async () => s.write(start(), toolChunk(running)));
    await act(async () => s.lose());
    await stepRow(unknown);
    noBox();
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.NETWORK);
  });

  it('stopped before the server answered: shows what is stored', async () => {
    approvals = [untilStopped];
    stored = () => json({ messages: [ask, waitingAnswer()], olderCursor: null });
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(1));
    await user.click(button(t.stop));
    await box();
  });

  it('stopped before that, and it cannot be read: the outcome is not known', async () => {
    approvals = [untilStopped];
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(1));
    await user.click(button(t.stop));
    await screen.findByRole('button', { name: t.retry });
    await stepRow(unknown);
    noBox();
  });

  it.each([
    ['read', () => json({ messages: [ask, waitingAnswer()], olderCursor: null })],
    ['not to be read', () => json({}, 500)],
  ])('stays busy until what is stored is %s', async (_, end) => {
    let read!: (res: Response) => void;
    approvals = [untilStopped];
    stored = () => new Promise((resolve) => (read = resolve));
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(1));
    await user.click(button(t.stop));
    await waitFor(() => expect(read).toBeDefined());
    await tick();
    // The write may be running: no new answer, and no message that the read would wipe.
    expect(regenerateButton()).toBeNull();
    await user.type(composer(), 'khác{Enter}');
    expect(bodies('/chat')).toHaveLength(0);
    expect(composer()).toHaveValue('khác');
    await user.click(button(t.stop)); // nothing more to stop
    await act(async () => read(end()));
    await waitFor(() => expect(screen.queryByRole('button', { name: t.stop })).toBeNull());
    expect(button(t.send)).toBeEnabled();
  });

  it('waits 10 seconds for what is stored, and shows nothing that comes later', async () => {
    let read!: (res: Response) => void;
    approvals = [untilStopped];
    stored = () => new Promise((resolve) => (read = resolve));
    const { user } = setup(waitingAnswer());
    await user.click(button('Cho phép'));
    await waitFor(() => expect(bodies('/chat/approvals')).toHaveLength(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await user.click(button(t.stop));
    await waitFor(() => expect(read).toBeDefined());
    await act(() => vi.advanceTimersByTimeAsync(8_000));
    expect(button(t.stop)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    // As when it cannot be read.
    await stepRow(unknown);
    expect(button(t.retry)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t.stop })).toBeNull();

    // The user may have gone on by now.
    await act(async () => read(json({ messages: [ask, waitingAnswer()], olderCursor: null })));
    await act(() => vi.advanceTimersByTimeAsync(100));
    await stepRow(unknown);
    noBox();
  });
});
