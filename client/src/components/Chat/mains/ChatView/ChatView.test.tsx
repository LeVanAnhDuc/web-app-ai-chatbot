import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { InstalledPlugin, ModelInfo } from '@ai-chatbot/shared';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { API_URL } from '@/libs/api';
import { stopChat } from '@/libs/chatStops';
import { clearRateLimited, isRateLimited } from '@/libs/rateLimitedModels';
import type { ChatMessage } from '@/libs/chatTransport';

const MODEL: ModelInfo = {
  id: 'gemini-flash-lite',
  provider: 'gemini',
  label: 'Gemini Flash Lite',
  descriptionKey: 'models.gemini-flash-lite.description',
};

const MODEL_B: ModelInfo = {
  id: 'llama-fast',
  provider: 'groq',
  label: 'Llama Fast',
  descriptionKey: 'models.llama-fast.description',
};

const modelsState = vi.hoisted(() => ({
  models: [] as ModelInfo[],
  /** Null: the same as `models`. */
  named: null as ModelInfo[] | null,
  status: 'ready' as 'loading' | 'ready' | 'error',
  retry: vi.fn(),
}));

vi.mock('@/hooks/useModels', async () => {
  const { useState } = await import('react');
  return {
    useModels: () => ({ ...modelsState, named: modelsState.named ?? modelsState.models }),
    // Same contract as the real hook: the picked id wins, else the first model.
    useSelectedModel: (models: ModelInfo[]) => {
      const [id, setId] = useState<string | null>(null);
      return [models.find((m) => m.id === id) ?? models[0] ?? null, setId];
    },
  };
});

import { ChatView } from './index';
import { withUsage } from '@/test/chat';
import { notionInstalled } from '@/test/plugins';

const fetchMock = vi.fn();

function streamResponse(text: string): Response {
  const chunks = [
    { type: 'start' },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: text },
    { type: 'text-end', id: 't1' },
    { type: 'finish' },
  ];
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}

beforeEach(() => {
  modelsState.models = [MODEL, MODEL_B];
  modelsState.named = null;
  modelsState.status = 'ready';
  modelsState.retry.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', withUsage(fetchMock));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(props: Partial<React.ComponentProps<typeof ChatView>> = {}) {
  const onConversationActivity = vi.fn();
  const onStreamEnd = vi.fn();
  // A fresh id per test: titles live in a module-level store keyed by id.
  const id = props.id ?? crypto.randomUUID();
  const { container } = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatView
          id={id}
          initialMessages={[]}
          initialOlderCursor={null}
          initialTitle={null}
          isNew
          onConversationActivity={onConversationActivity}
          onStreamEnd={onStreamEnd}
          {...props}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return {
    id,
    container,
    onConversationActivity,
    onStreamEnd,
    user: userEvent.setup({ delay: null }),
  };
}

async function sendText(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByRole('textbox', { name: messages.chat.composerLabel }), text);
  await user.click(screen.getByRole('button', { name: messages.chat.send }));
}

function bodyOf(call: number) {
  return JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
}

describe('ChatView: a model an admin switched off (FR-49)', () => {
  it('still names the answers it gave, and is not offered', async () => {
    const OFF: ModelInfo = { ...MODEL_B, id: 'm-off', label: 'Model đã tắt' };
    modelsState.named = [MODEL, MODEL_B, OFF];
    const { user } = setup({
      isNew: false,
      initialMessages: [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hỏi' }] },
        {
          id: 'a1',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Đáp' }],
          metadata: { modelId: OFF.id, status: 'complete' },
        },
      ],
    });
    expect(screen.getByText(`${OFF.label} · Groq`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: new RegExp(MODEL.label) }));
    expect(await screen.findByText(MODEL_B.label)).toBeInTheDocument();
    expect(screen.queryByText(OFF.label)).toBeNull();
  });
});

describe('ChatView: another model stands in (FR-34)', () => {
  const streamOf = (metadata: object[], text: string | null) =>
    new Response(
      [
        { type: 'start', messageId: 'a1', messageMetadata: { modelId: MODEL.id } },
        ...metadata.map((messageMetadata) => ({ type: 'message-metadata', messageMetadata })),
        ...(text
          ? [
              { type: 'text-start', id: 't1' },
              { type: 'text-delta', id: 't1', delta: text },
              { type: 'text-end', id: 't1' },
              { type: 'finish' },
            ]
          : [{ type: 'error', errorText: 'PROVIDER_TIMEOUT' }]),
      ]
        .map((c) => `data: ${JSON.stringify(c)}\n\n`)
        .join(''),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    );
  const swap = {
    modelId: MODEL_B.id,
    fallback: { from: MODEL.id, code: 'PROVIDER_RATE_LIMITED' },
  };
  const notice = 'Gemini Flash Lite đã hết hạn mức miễn phí nên Llama Fast trả lời thay.';

  beforeEach(() => {
    localStorage.clear();
    clearRateLimited();
  });

  it('says who answered and why, and keeps the chosen model', async () => {
    fetchMock.mockImplementation(async () => streamOf([swap], 'Chào'));
    const { user } = setup();
    await sendText(user, 'Hỏi');
    expect(await screen.findByText(notice)).toBeInTheDocument();
    expect(bodyOf(0)).toMatchObject({ modelId: MODEL.id, fallback: true });
    await waitFor(() => expect(isRateLimited(MODEL.id)).toBe(true));
    await sendText(user, 'Hỏi nữa');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(1).modelId).toBe(MODEL.id);
  });

  it('shows the failure of the chosen model when nobody could answer', async () => {
    const back = { modelId: MODEL.id, fallback: null };
    fetchMock.mockImplementation(async () => streamOf([swap, back], null));
    const { user } = setup();
    await sendText(user, 'Hỏi');
    expect(await screen.findByText('Gemini phản hồi quá lâu')).toBeInTheDocument();
    expect(screen.queryByText(/trả lời thay/)).toBeNull();
  });

  it('is asked for no more once it is switched off, also after a reload', async () => {
    fetchMock.mockImplementation(async () => streamOf([], 'Chào'));
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Gemini Flash Lite/ }));
    const item = screen.getByRole('menuitemcheckbox', { name: /Tự đổi model khi lỗi/ });
    expect(item).toBeChecked();
    await user.click(item);
    expect(item).not.toBeChecked();
    expect(localStorage.getItem('ai-chatbot:fallback')).toBe('off');
    await user.keyboard('{Escape}');
    await sendText(user, 'Hỏi');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(bodyOf(0)).not.toHaveProperty('fallback');
  });
});

describe('ChatView', () => {
  it('moves a new chat to /c/<id> on the first send, once, without navigating', async () => {
    fetchMock.mockImplementation(async () => streamResponse('Chào bạn'));
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const { id, onConversationActivity, onStreamEnd, user } = setup();

    await sendText(user, 'Xin   chào');

    // The URL moves once the server accepted the request, not at click time.
    await waitFor(() => expect(replaceState).toHaveBeenCalledTimes(1));
    expect(replaceState).toHaveBeenCalledWith(null, '', `/c/${id}`);
    expect(onConversationActivity).toHaveBeenCalledTimes(1);
    expect(onConversationActivity).toHaveBeenCalledWith({ id, title: 'Xin chào' });
    expect(await screen.findByText('Chào bạn')).toBeInTheDocument();
    await waitFor(() => expect(onStreamEnd).toHaveBeenCalledWith(id));
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_URL}/chat`);
    expect(bodyOf(0)).toMatchObject({
      conversationId: id,
      isNew: true,
      modelId: 'gemini-flash-lite',
      trigger: 'submit-message',
    });
  });

  it('reports the second send as not new and does not touch the URL again', async () => {
    fetchMock.mockImplementation(async () => streamResponse('Trả lời'));
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const { onConversationActivity, onStreamEnd, user } = setup();

    await sendText(user, 'Một');
    await waitFor(() => expect(onStreamEnd).toHaveBeenCalledTimes(1));
    await sendText(user, 'Hai');
    await waitFor(() => expect(onStreamEnd).toHaveBeenCalledTimes(2));

    expect(onConversationActivity).toHaveBeenCalledTimes(2);
    expect(onConversationActivity.mock.calls[0][0]).toMatchObject({ title: 'Một' });
    expect(onConversationActivity.mock.calls[1][0]).toMatchObject({ title: 'Một' });
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(bodyOf(1).isNew).toBe(false);
    expect(bodyOf(1)).not.toHaveProperty('messages');
    expect(bodyOf(1).message.parts).toEqual([{ type: 'text', text: 'Hai' }]);
  });

  it.each([400, 500])(
    'keeps a first send that failed with HTTP %i new, so the retry is not a 404',
    async (status) => {
      fetchMock
        .mockResolvedValueOnce(new Response('{"code":"VALIDATION_FAILED"}', { status }))
        .mockImplementation(async () => streamResponse('ok'));
      const { onStreamEnd, user } = setup();

      await sendText(user, 'Một');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      // Wait for the failed request to settle (the send button is locked while busy).
      await user.type(screen.getByRole('textbox', { name: messages.chat.composerLabel }), 'Hai');
      const send = screen.getByRole('button', { name: messages.chat.send });
      await waitFor(() => expect(send).toBeEnabled());
      expect(onStreamEnd).not.toHaveBeenCalled();
      await user.click(send);
      await waitFor(() => expect(onStreamEnd).toHaveBeenCalledTimes(1));

      expect(bodyOf(0).isNew).toBe(true);
      expect(bodyOf(1).isNew).toBe(true);
    },
  );

  it('leaves the URL at / when the first send fails, then moves it on the successful retry', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{"code":"INTERNAL"}', { status: 500 }))
      .mockImplementation(async () => streamResponse('ok'));
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const { id, user } = setup();

    await sendText(user, 'Một');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(messages.errors.INTERNAL);
    expect(replaceState).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: messages.chat.retry }));
    await waitFor(() => expect(replaceState).toHaveBeenCalledTimes(1));
    expect(replaceState).toHaveBeenCalledWith(null, '', `/c/${id}`);
    // The retry re-sends the same user message (same id) as a new chat.
    expect(bodyOf(1).isNew).toBe(true);
    expect(bodyOf(1).message.id).toBe(bodyOf(0).message.id);
    expect(await screen.findByText('ok')).toBeInTheDocument();
    expect(screen.getAllByText('Một')).toHaveLength(1);
  });

  it('sends the suggestion text when a suggestion is clicked', async () => {
    fetchMock.mockImplementation(async () => streamResponse('ok'));
    const { user } = setup();
    const first = messages.chat.suggestions[0];
    await user.click(screen.getByRole('button', { name: new RegExp(first.title) }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(bodyOf(0).message.parts).toEqual([{ type: 'text', text: first.prompt }]);
  });

  it('renders the user message and the markdown answer with the provider rail', async () => {
    fetchMock.mockImplementation(async () => streamResponse('Đây là **đậm**'));
    const { container, user } = setup();
    await sendText(user, 'Hỏi');
    expect(await screen.findByText('đậm')).toBeInTheDocument();
    expect(container.querySelector('strong')?.textContent).toBe('đậm');
    expect(container.querySelector('[data-rail][data-provider="gemini"]')).not.toBeNull();
    expect(screen.getByText('Hỏi')).toBeInTheDocument();
  });

  it('stops a running answer from the same button and shows "Đã dừng" with regenerate', async () => {
    // A stream that never ends until aborted.
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const enc = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(enc.encode('data: {"type":"start"}\n\n'));
          init.signal?.addEventListener('abort', () =>
            controller.error(new DOMException('x', 'AbortError')),
          );
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
      });
    });
    const { user } = setup();
    await sendText(user, 'Dài');
    await user.click(await screen.findByRole('button', { name: messages.chat.stop }));
    expect(await screen.findByText(messages.chat.stopped)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.chat.regenerate })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.chat.stop })).toBeNull();
  });

  it('can be stopped from outside through the stop registry (the sidebar delete dialog)', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const enc = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(enc.encode('data: {"type":"start"}\n\n'));
          init.signal?.addEventListener('abort', () =>
            controller.error(new DOMException('x', 'AbortError')),
          );
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
      });
    });
    const { user, id } = setup();
    await sendText(user, 'Dài');
    await screen.findByRole('button', { name: messages.chat.stop });
    await act(async () => {
      await stopChat(id);
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: messages.chat.stop })).toBeNull(),
    );
  });

  it('keeps the old answer, not labelled stopped, when a regenerate is stopped before its first token', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const enc = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(enc.encode('data: {"type":"start"}\n\n'));
          init.signal?.addEventListener('abort', () =>
            controller.error(new DOMException('x', 'AbortError')),
          );
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
      });
    });
    const initial: ChatMessage[] = [
      { id: 'a', role: 'user', parts: [{ type: 'text', text: 'Câu hỏi' }] },
      {
        id: 'b',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Đáp án cũ' }],
        metadata: { modelId: MODEL.id, status: 'complete' },
      },
    ];
    const { user } = setup({ isNew: false, initialMessages: initial, initialTitle: 'T' });

    await user.click(screen.getByRole('button', { name: messages.chat.regenerate }));
    await user.click(await screen.findByRole('button', { name: messages.chat.stop }));

    expect(await screen.findByText('Đáp án cũ')).toBeInTheDocument();
    expect(screen.queryByText(messages.chat.stopped)).toBeNull();
    expect(screen.getByRole('button', { name: messages.chat.regenerate })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('restores the old answer and shows the error panel under it when a regenerate is rate limited (Review Focus 5)', async () => {
    clearRateLimited();
    const errorStream = new Response(
      [{ type: 'start' }, { type: 'error', errorText: 'PROVIDER_RATE_LIMITED' }]
        .map((c) => `data: ${JSON.stringify(c)}\n\n`)
        .join('') + 'data: [DONE]\n\n',
      {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
      },
    );
    fetchMock.mockResolvedValueOnce(errorStream);
    const initial: ChatMessage[] = [
      { id: 'a', role: 'user', parts: [{ type: 'text', text: 'Câu hỏi' }] },
      {
        id: 'b',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Đáp án cũ' }],
        metadata: { modelId: MODEL.id, status: 'complete' },
      },
    ];
    const { user } = setup({ isNew: false, initialMessages: initial, initialTitle: 'T' });

    await user.click(screen.getByRole('button', { name: messages.chat.regenerate }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`${messages.providers.gemini} đã hết hạn mức miễn phí`);
    // Old answer is back on screen, above the panel, and is the only assistant message.
    expect(await screen.findByText('Đáp án cũ')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(isRateLimited(MODEL.id)).toBe(true);
    expect(bodyOf(0)).toMatchObject({ trigger: 'regenerate-message', isNew: false });
    expect(bodyOf(0)).not.toHaveProperty('message');
  });

  it('retries a failed regenerate with another regenerate request', async () => {
    fetchMock.mockImplementation(async () => streamResponse('Mới'));
    const initial: ChatMessage[] = [
      { id: 'a', role: 'user', parts: [{ type: 'text', text: 'Hỏi' }] },
      {
        id: 'b',
        role: 'assistant',
        parts: [],
        metadata: { modelId: MODEL.id, status: 'error', errorCode: 'PROVIDER_TIMEOUT' },
      },
    ];
    const { user } = setup({ isNew: false, initialMessages: initial, initialTitle: 'T' });
    await user.click(screen.getByRole('button', { name: messages.chat.retry }));
    expect(await screen.findByText('Mới')).toBeInTheDocument();
    expect(bodyOf(0).trigger).toBe('regenerate-message');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not rewrite the URL for an existing conversation', async () => {
    fetchMock.mockImplementation(async () => streamResponse('ok'));
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const initial: ChatMessage[] = [
      { id: 'a', role: 'user', parts: [{ type: 'text', text: 'Câu cũ' }] },
      { id: 'b', role: 'assistant', parts: [{ type: 'text', text: 'Đáp cũ' }] },
    ];
    const { id, onConversationActivity, user } = setup({
      isNew: false,
      initialMessages: initial,
      initialTitle: 'Tiêu đề',
    });

    expect(screen.getByText('Câu cũ')).toBeInTheDocument();
    expect(screen.getByText('Đáp cũ')).toBeInTheDocument();
    await sendText(user, 'Mới');
    await waitFor(() =>
      expect(onConversationActivity).toHaveBeenCalledWith({ id, title: 'Tiêu đề' }),
    );

    expect(replaceState).not.toHaveBeenCalled();
    expect(bodyOf(0).isNew).toBe(false);
  });

  it('ignores an empty message', async () => {
    const { onConversationActivity, user } = setup();
    await user.type(screen.getByRole('textbox', { name: messages.chat.composerLabel }), '   ');
    expect(screen.queryByRole('button', { name: messages.chat.send })).toBeNull();
    expect(onConversationActivity).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('has exactly one model picker, below the box, and the title in the top bar', () => {
    const bar = document.createElement('div');
    document.body.append(bar);
    render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <QueryClientProvider client={new QueryClient()}>
          <TopBarSlotContext.Provider value={bar}>
            <ChatView
              id="t"
              initialMessages={[]}
              initialOlderCursor={null}
              initialTitle="Tên chat"
              isNew={false}
            />
          </TopBarSlotContext.Provider>
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    const pickers = screen.getAllByRole('button', { name: new RegExp(MODEL.label) });
    expect(pickers).toHaveLength(1);
    expect(bar).not.toContainElement(pickers[0]);
    // Shown at every width: no class hides it on phones.
    expect(within(bar).getByText('Tên chat').className).not.toContain('hidden');
    bar.remove();
  });

  describe('skills (FR-17)', () => {
    const SKILL = { id: 'sk-1', name: 'dich', description: 'd', instructions: 'i' };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const chatCalls = () =>
      fetchMock.mock.calls.flatMap(([url], i) => (url === `${API_URL}/chat` ? [bodyOf(i)] : []));
    const skillCalls = () => fetchMock.mock.calls.filter(([url]) => url === `${API_URL}/skills`);
    const NOTION = notionInstalled({
      skills: [{ id: 'notion:tom-tat', description: 'Tóm tắt' }],
    });
    let plugins: InstalledPlugin[] = [];
    beforeEach(() => void (plugins = []));
    /** `/skills` and `/plugins` answer the lists; `/chat` answers with the given responses in turn. */
    const serve = (...answers: (() => Response)[]) => {
      let n = 0;
      fetchMock.mockImplementation(async (url: string) =>
        url === `${API_URL}/skills`
          ? json({ skills: [SKILL] })
          : url === `${API_URL}/plugins`
            ? json({ plugins })
            : answers[n++](),
      );
    };
    const box = () => screen.getByLabelText(messages.chat.composerLabel);
    const chip = () => screen.queryByRole('button', { name: 'Bỏ skill /dich' });
    async function sendWithSkill(user: ReturnType<typeof userEvent.setup>, text: string) {
      await user.type(box(), '/');
      await user.click(await screen.findByRole('option', { name: /\/dich/ }));
      await user.type(box(), text);
      await user.click(screen.getByRole('button', { name: messages.chat.send }));
    }
    const gone = () =>
      json({ code: 'VALIDATION_FAILED', fields: { skillId: 'SKILL_NOT_FOUND' } }, 400);
    const bubbleOf = (text: string) => within(screen.getByText(text).closest('article')!);

    it('sends the skill with its message only, and shows it in the bubble', async () => {
      serve(
        () => streamResponse('một'),
        () => streamResponse('hai'),
      );
      const { user } = setup();
      await sendWithSkill(user, 'Hello');
      expect(await screen.findByText('một')).toBeInTheDocument();
      expect(bubbleOf('Hello').getByText('/dich')).toBeInTheDocument();
      await user.type(box(), 'Tiếp{Enter}');
      expect(await screen.findByText('hai')).toBeInTheDocument();
      expect(chatCalls()[0].skillId).toBe('sk-1');
      expect(chatCalls()[1]).not.toHaveProperty('skillId');
      expect(bubbleOf('Tiếp').queryByText('/dich')).toBeNull();
    });

    it('shows the skill of a stored message (after a reload)', () => {
      setup({
        isNew: false,
        initialTitle: 'T',
        initialMessages: [
          {
            id: 'a',
            role: 'user',
            parts: [{ type: 'text', text: 'Hello' }],
            metadata: { skillName: 'dich' },
          },
        ],
      });
      expect(screen.getByText('/dich')).toBeInTheDocument();
    });

    it('a retry sends the same skill again', async () => {
      serve(
        () => json({ code: 'INTERNAL' }, 500),
        () => streamResponse('ok'),
      );
      const { user } = setup();
      await sendWithSkill(user, 'Hello');
      await user.click(await screen.findByRole('button', { name: messages.chat.retry }));
      expect(await screen.findByText('ok')).toBeInTheDocument();
      expect(chatCalls().map((b) => b.skillId)).toEqual(['sk-1', 'sk-1']);
      expect(screen.getByText('/dich')).toBeInTheDocument();
    });

    it('SKILL_NOT_FOUND: says so, drops the chip, gives the text back, refetches the skills', async () => {
      const toastError = vi.spyOn(toast, 'error');
      serve(gone, () => streamResponse('ok'));
      const { user, onConversationActivity } = setup();
      await sendWithSkill(user, 'Hello');
      await waitFor(() => expect(box()).toHaveValue('Hello'));
      expect(toastError).toHaveBeenCalledTimes(1);
      expect(toastError).toHaveBeenCalledWith(messages.errors.SKILL_NOT_FOUND);
      expect(chip()).toBeNull();
      expect(screen.queryByRole('article')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText(messages.app.greeting)).toBeInTheDocument();
      await user.clear(box());
      await user.type(box(), '/');
      await waitFor(() => expect(skillCalls()).toHaveLength(2));

      // The chat is still new and takes its title from what is really sent.
      await user.clear(box());
      await user.type(box(), 'Khác');
      await user.click(screen.getByRole('button', { name: messages.chat.send }));
      expect(await screen.findByText('ok')).toBeInTheDocument();
      expect(chatCalls()[1]).toMatchObject({ isNew: true });
      expect(chatCalls()[1]).not.toHaveProperty('skillId');
      expect(onConversationActivity).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Khác' }),
      );
      toastError.mockRestore();
    });

    it('a skill of an app goes by its id; when the app is gone the text comes back', async () => {
      const toastError = vi.spyOn(toast, 'error');
      plugins = [NOTION];
      serve(gone);
      const { user } = setup();
      await user.type(box(), '/tom');
      await user.click(await screen.findByRole('option', { name: /\/notion:tom-tat/ }));
      await user.type(box(), 'Hello{Enter}');
      await waitFor(() => expect(box()).toHaveValue('Hello'));
      expect(chatCalls()[0].skillId).toBe('notion:tom-tat');
      expect(toastError).toHaveBeenCalledWith(messages.errors.SKILL_NOT_FOUND);
      expect(screen.queryByRole('button', { name: 'Bỏ skill /notion:tom-tat' })).toBeNull();
      // The list was out of date: the next look asks again.
      plugins = [];
      await user.clear(box());
      await user.type(box(), '/');
      await waitFor(() => expect(screen.queryByRole('option', { name: /notion/ })).toBeNull());
      expect(screen.getByRole('option', { name: /dich/ })).toBeInTheDocument();
      toastError.mockRestore();
    });

    it('shows the long name of one of an app in the bubble and while editing', async () => {
      const { user } = setup({
        isNew: false,
        initialTitle: 'T',
        initialMessages: [
          {
            id: 'a',
            role: 'user',
            parts: [{ type: 'text', text: 'Hello' }],
            metadata: { skillName: 'linear:tom-tat-cong-viec' },
          },
        ],
      });
      // jsdom has no layout: cut inside the bubble rather than wider than it.
      expect(screen.getByText('/linear:tom-tat-cong-viec')).toHaveClass('max-w-full', 'truncate');
      await user.click(screen.getByRole('button', { name: messages.chat.edit }));
      expect(
        screen.getByRole('button', { name: 'Bỏ skill /linear:tom-tat-cong-viec' }),
      ).toHaveClass('max-w-full');
    });

    it('SKILL_NOT_FOUND keeps what was typed in the meantime', async () => {
      let answer!: (r: Response) => void;
      fetchMock.mockImplementation((url: string) =>
        url === `${API_URL}/skills`
          ? Promise.resolve(json({ skills: [SKILL] }))
          : new Promise((resolve) => (answer = resolve)),
      );
      const { user } = setup();
      await sendWithSkill(user, 'Hello');
      await user.type(box(), 'thêm');
      act(() => answer(gone()));
      await waitFor(() => expect(box()).toHaveValue('Hello\n\nthêm'));
    });
  });

  describe('send with another model (FR-07)', () => {
    const failed: ChatMessage[] = [
      { id: 'a', role: 'user', parts: [{ type: 'text', text: 'Hỏi' }] },
      {
        id: 'b',
        role: 'assistant',
        parts: [],
        metadata: { modelId: MODEL.id, status: 'error', errorCode: 'PROVIDER_RATE_LIMITED' },
      },
    ];
    const openFromPanel = async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(screen.getByRole('button', { name: messages.chat.switchModel }));

    it('opens the picker and, once another model is picked, resends once with it', async () => {
      fetchMock.mockImplementation(async () => streamResponse('Đã trả lời'));
      const { user } = setup({ isNew: false, initialMessages: failed, initialTitle: 'T' });

      await openFromPanel(user);
      expect(fetchMock).not.toHaveBeenCalled();
      await user.click(
        await screen.findByRole('menuitemradio', { name: new RegExp(MODEL_B.label) }),
      );

      expect(await screen.findByText('Đã trả lời')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(bodyOf(0)).toMatchObject({ trigger: 'regenerate-message', modelId: MODEL_B.id });
    });

    it('sends nothing when the picker closes without a change, nor later when a model is picked from the composer', async () => {
      fetchMock.mockImplementation(async () => streamResponse('x'));
      const { user } = setup({ isNew: false, initialMessages: failed, initialTitle: 'T' });

      await openFromPanel(user);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('menuitemradio')).toBeNull());
      await user.click(screen.getByRole('button', { name: new RegExp(MODEL.label) }));
      await user.click(
        await screen.findByRole('menuitemradio', { name: new RegExp(MODEL_B.label) }),
      );
      await new Promise((r) => setTimeout(r, 30));

      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('waits for the server to accept the message before reporting activity', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"code":"INTERNAL"}', { status: 500 }));
    fetchMock.mockImplementation(async () => streamResponse('ok'));
    const { id, onConversationActivity, user } = setup();

    await sendText(user, 'Một');
    await screen.findByRole('alert');
    expect(onConversationActivity).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: messages.chat.retry }));
    await waitFor(() => expect(onConversationActivity).toHaveBeenCalledTimes(1));
    expect(onConversationActivity).toHaveBeenCalledWith({ id, title: 'Một' });
  });

  it('shows no panel for CHAT_DUPLICATE and loads the stored answer instead', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{"code":"CHAT_DUPLICATE"}', { status: 409 }))
      .mockImplementation(async (url: string) =>
        String(url).includes('/conversations/')
          ? new Response(
              JSON.stringify({
                conversation: { id: 'x', title: 'T', lastMessageAt: new Date().toISOString() },
                messages: [
                  { id: 'u0', role: 'user', parts: [{ type: 'text', text: 'Hỏi' }] },
                  {
                    id: 'a0',
                    role: 'assistant',
                    parts: [{ type: 'text', text: 'Đáp án đã lưu' }],
                    metadata: { modelId: MODEL.id, status: 'complete' },
                  },
                ],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            )
          : streamResponse('không được gọi'),
      );
    const { id, user } = setup({ isNew: false, initialTitle: 'T' });

    await sendText(user, 'Hỏi');

    expect(await screen.findByText('Đáp án đã lưu')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetchMock.mock.calls[1][0]).toBe(`${API_URL}/conversations/${id}`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to the normal error panel when reloading the stored answer fails', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{"code":"CHAT_DUPLICATE"}', { status: 409 }))
      .mockResolvedValueOnce(new Response('{"code":"INTERNAL"}', { status: 500 }));
    const { user } = setup({ isNew: false, initialTitle: 'T' });

    await sendText(user, 'Hỏi');

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.CHAT_DUPLICATE);
    expect(screen.getByRole('button', { name: messages.chat.retry })).toBeInTheDocument();
  });

  it('shows an error line with a retry when the model list fails to load', async () => {
    modelsState.models = [];
    modelsState.status = 'error';
    const { user } = setup();

    expect(screen.getByText(messages.chat.modelsError)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.chat.retry }));
    expect(modelsState.retry).toHaveBeenCalledTimes(1);
  });

  it('shows the "conversation gone" screen when POST /chat answers 404', async () => {
    fetchMock.mockImplementation(async () => new Response('{"code":"NOT_FOUND"}', { status: 404 }));
    const { user } = setup({ isNew: false, initialTitle: 'Cũ' });

    await sendText(user, 'Alo');

    expect(await screen.findByText(messages.chat.goneTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: messages.chat.goneAction })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
