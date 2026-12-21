import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { API_URL } from '@/lib/api';
import type { ChatMessage } from '@/lib/chat-transport';

const MODEL: ModelInfo = {
  id: 'gemini-flash-lite',
  provider: 'gemini',
  label: 'Gemini Flash Lite',
  descriptionKey: 'models.gemini-flash-lite.description',
};

vi.mock('@/lib/models', () => ({
  useModels: () => ({ models: [MODEL], status: 'ready', retry: vi.fn() }),
  useSelectedModel: () => [MODEL, vi.fn()],
}));

import { ChatView } from './chat-view';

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
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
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
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ChatView
        id={id}
        initialMessages={[]}
        initialTitle={null}
        isNew
        onConversationActivity={onConversationActivity}
        onStreamEnd={onStreamEnd}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { id, onConversationActivity, onStreamEnd, user: userEvent.setup({ delay: null }) };
}

async function sendText(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByRole('textbox', { name: messages.chat.composerLabel }), text);
  await user.click(screen.getByRole('button', { name: messages.chat.send }));
}

function bodyOf(call: number) {
  return JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
}

describe('ChatView', () => {
  it('moves a new chat to /c/<id> on the first send, once, without navigating', async () => {
    fetchMock.mockImplementation(async () => streamResponse('Chào bạn'));
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const { id, onConversationActivity, onStreamEnd, user } = setup();

    await sendText(user, 'Xin   chào');

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(null, '', `/c/${id}`);
    expect(onConversationActivity).toHaveBeenCalledTimes(1);
    expect(onConversationActivity).toHaveBeenCalledWith({ id, title: 'Xin chào', isNew: true });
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
    expect(onConversationActivity.mock.calls[0][0]).toMatchObject({ isNew: true });
    expect(onConversationActivity.mock.calls[1][0]).toMatchObject({ title: 'Một', isNew: false });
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
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(replaceState).not.toHaveBeenCalled();
    expect(onConversationActivity).toHaveBeenCalledWith({ id, title: 'Tiêu đề', isNew: false });
    expect(bodyOf(0).isNew).toBe(false);
  });

  it('ignores an empty message', async () => {
    const { onConversationActivity, user } = setup();
    await user.type(screen.getByRole('textbox', { name: messages.chat.composerLabel }), '   ');
    expect(screen.getByRole('button', { name: messages.chat.send })).toBeDisabled();
    expect(onConversationActivity).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the "conversation gone" screen when POST /chat answers 404', async () => {
    fetchMock.mockImplementation(
      async () => new Response('{"code":"NOT_FOUND"}', { status: 404 }),
    );
    const { user } = setup({ isNew: false, initialTitle: 'Cũ' });

    await sendText(user, 'Alo');

    expect(await screen.findByText(messages.chat.goneTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: messages.chat.goneAction })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
