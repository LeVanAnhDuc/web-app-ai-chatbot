import type { ChatRequestBody } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_URL } from './api';
import { chatErrorStatus, createChatTransport, type ChatMessage } from './chatTransport';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function streamResponse(): Response {
  const chunks = [
    { type: 'start' },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: 'ok' },
    { type: 'text-end', id: 't1' },
    { type: 'finish' },
  ];
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}

const userMessage: ChatMessage = {
  id: 'm-2',
  role: 'user',
  parts: [{ type: 'text', text: 'Câu hỏi mới' }],
};
const history: ChatMessage[] = [
  { id: 'm-0', role: 'user', parts: [{ type: 'text', text: 'Câu hỏi cũ' }] },
  { id: 'm-1', role: 'assistant', parts: [{ type: 'text', text: 'Trả lời cũ' }] },
  userMessage,
];

function setup(isNew = true, over: Partial<Parameters<typeof createChatTransport>[0]> = {}) {
  return createChatTransport({
    conversationId: 'c-1',
    getModelId: () => 'gemini-flash-lite',
    isNew: () => isNew,
    getEdit: () => null,
    ...over,
  });
}

function sentBody(call = 0): ChatRequestBody & Record<string, unknown> {
  const init = fetchMock.mock.calls[call][1] as RequestInit;
  return JSON.parse(init.body as string);
}

describe('createChatTransport', () => {
  it('names the apps switched off only in the request that creates the conversation', async () => {
    const send = async (isNew: boolean, off: string[]) => {
      fetchMock.mockResolvedValueOnce(streamResponse());
      await setup(isNew, { getPluginsOff: () => off }).sendMessages({
        chatId: 'c-1',
        messages: history,
        trigger: 'submit-message',
        messageId: undefined,
        abortSignal: undefined,
      });
      return sentBody(fetchMock.mock.calls.length - 1);
    };
    expect(await send(true, ['p1', 'p2'])).toMatchObject({ pluginsOff: ['p1', 'p2'] });
    expect(await send(true, [])).not.toHaveProperty('pluginsOff');
    expect(await send(false, ['p1'])).not.toHaveProperty('pluginsOff');
  });

  it('posts only the newest message to /chat with credentials included', async () => {
    fetchMock.mockResolvedValueOnce(streamResponse());
    await setup().sendMessages({
      chatId: 'c-1',
      messages: history,
      trigger: 'submit-message',
      messageId: undefined,
      abortSignal: undefined,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_URL}/chat`);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.credentials).toBe('include');
    expect(sentBody()).toEqual({
      conversationId: 'c-1',
      isNew: true,
      modelId: 'gemini-flash-lite',
      trigger: 'submit-message',
      message: { id: 'm-2', role: 'user', parts: [{ type: 'text', text: 'Câu hỏi mới' }] },
    });
    expect(sentBody()).not.toHaveProperty('messages');
    expect(JSON.stringify(sentBody())).not.toContain('Câu hỏi cũ');
  });

  it('sends isNew false for an existing conversation', async () => {
    fetchMock.mockResolvedValueOnce(streamResponse());
    await setup(false).sendMessages({
      chatId: 'c-1',
      messages: history,
      trigger: 'submit-message',
      messageId: undefined,
      abortSignal: undefined,
    });
    expect(sentBody().isNew).toBe(false);
  });

  it('sends no message and no history on regenerate', async () => {
    fetchMock.mockResolvedValueOnce(streamResponse());
    await setup(false).sendMessages({
      chatId: 'c-1',
      messages: history.slice(0, 1),
      trigger: 'regenerate-message',
      messageId: 'm-1',
      abortSignal: undefined,
    });
    const body = sentBody();
    expect(body).toEqual({
      conversationId: 'c-1',
      isNew: false,
      modelId: 'gemini-flash-lite',
      trigger: 'regenerate-message',
    });
    expect(body).not.toHaveProperty('message');
    expect(body).not.toHaveProperty('messages');
  });

  it('names the message a submit replaces, but not on regenerate', async () => {
    fetchMock.mockImplementation(async () => streamResponse());
    const transport = setup(false, { getEdit: () => ({ target: 'm-0', removes: ['m-1'] }) });
    const common = {
      chatId: 'c-1',
      messages: history,
      messageId: undefined,
      abortSignal: undefined,
    };
    await transport.sendMessages({ ...common, trigger: 'submit-message' });
    await transport.sendMessages({ ...common, trigger: 'regenerate-message' });
    expect(sentBody(0)).toMatchObject({ replaceFrom: 'm-0', removes: ['m-1'] });
    expect(sentBody(1)).not.toHaveProperty('replaceFrom');
    expect(sentBody(1)).not.toHaveProperty('removes');
  });

  it('names the versions of the answers an edit removes, when some used tools', async () => {
    const edit = { target: 'm-0', removes: ['m-1'] };
    const send = async (versions: Record<string, string>) => {
      fetchMock.mockResolvedValueOnce(streamResponse());
      await setup(false, { getEdit: () => ({ ...edit, versions }) }).sendMessages({
        chatId: 'c-1',
        messages: history,
        trigger: 'submit-message',
        messageId: undefined,
        abortSignal: undefined,
      });
      return sentBody(fetchMock.mock.calls.length - 1);
    };
    expect(await send({ 'm-1': '2?' })).toMatchObject({ versions: { 'm-1': '2?' } });
    expect(await send({})).not.toHaveProperty('versions');
  });

  it('says which answer is written again or gone on with, and in which state', async () => {
    const send = async (trigger: 'submit-message' | 'regenerate-message', metadata: unknown) => {
      fetchMock.mockResolvedValueOnce(streamResponse());
      await setup(false).sendMessages({
        chatId: 'c-1',
        messages: history.slice(0, 2),
        trigger,
        messageId: undefined,
        abortSignal: undefined,
        metadata,
      });
      return sentBody(fetchMock.mock.calls.length - 1);
    };
    const seen = { answerId: 'm-1', answerVersion: '1' };
    const common = { conversationId: 'c-1', isNew: false, modelId: 'gemini-flash-lite', ...seen };
    expect(await send('regenerate-message', { kind: 'again', ...seen })).toEqual({
      ...common,
      trigger: 'regenerate-message',
    });
    // useChat calls it a submit without a message; the server knows it as a regenerate.
    expect(await send('submit-message', { kind: 'again', ...seen, continues: true })).toEqual({
      ...common,
      trigger: 'regenerate-message',
      continues: true,
    });
  });

  it('posts decisions to /chat/approvals: ids and yes or no, nothing of the calls', async () => {
    fetchMock.mockResolvedValueOnce(streamResponse());
    const getModelId = vi.fn(() => 'x');
    await setup(false, { getModelId }).sendMessages({
      chatId: 'c-1',
      messages: history.slice(0, 2),
      trigger: 'submit-message',
      messageId: undefined,
      abortSignal: undefined,
      metadata: {
        kind: 'approve',
        messageId: 'm-1',
        version: '1?',
        decisions: [{ toolCallId: 'w1', approved: true }],
      },
    });
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_URL}/chat/approvals`);
    expect(sentBody()).toEqual({
      conversationId: 'c-1',
      messageId: 'm-1',
      version: '1?',
      decisions: [{ toolCallId: 'w1', approved: true }],
    });
    expect(getModelId).not.toHaveBeenCalled();
  });

  it('reports acceptance only when the server answered with a stream', async () => {
    const onAccepted = vi.fn();
    const transport = setup(false, { onAccepted });
    const send = () =>
      transport.sendMessages({
        chatId: 'c-1',
        messages: history,
        trigger: 'submit-message',
        messageId: undefined,
        abortSignal: undefined,
      });
    fetchMock.mockResolvedValueOnce(new Response('{"code":"CHAT_BUSY"}', { status: 409 }));
    await send().catch(() => undefined);
    expect(onAccepted).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(streamResponse());
    await send();
    expect(onAccepted).toHaveBeenCalledTimes(1);
  });

  it('on a 401 refreshes the session once and retries the same request', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === `${API_URL}/auth/refresh`) return new Response('{}', { status: 200 });
      const chatCalls = fetchMock.mock.calls.filter((c) => c[0] === `${API_URL}/chat`).length;
      return chatCalls === 1
        ? new Response('{"code":"UNAUTHENTICATED"}', { status: 401 })
        : streamResponse();
    });

    await setup().sendMessages({
      chatId: 'c-1',
      messages: history,
      trigger: 'submit-message',
      messageId: undefined,
      abortSignal: undefined,
    });

    const urls = fetchMock.mock.calls.map((c) => c[0]);
    expect(urls).toEqual([`${API_URL}/chat`, `${API_URL}/auth/refresh`, `${API_URL}/chat`]);
    expect(sentBody(2)).toEqual(sentBody(0));
  });

  it('does not retry a second time when the retry is a 401 as well', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === `${API_URL}/auth/refresh`
        ? new Response('{}', { status: 200 })
        : new Response('{"code":"UNAUTHENTICATED"}', { status: 401 }),
    );

    await expect(
      setup().sendMessages({
        chatId: 'c-1',
        messages: history,
        trigger: 'submit-message',
        messageId: undefined,
        abortSignal: undefined,
      }),
    ).rejects.toSatisfy((e) => chatErrorStatus(e) === 401);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('chatErrorStatus', () => {
  it('reads the HTTP status off a failed response error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"code":"NOT_FOUND"}', { status: 404 }));
    const error = await setup()
      .sendMessages({
        chatId: 'c-1',
        messages: history,
        trigger: 'submit-message',
        messageId: undefined,
        abortSignal: undefined,
      })
      .catch((e: unknown) => e);
    expect(chatErrorStatus(error)).toBe(404);
  });

  it('is null for anything else', () => {
    expect(chatErrorStatus(new Error('boom'))).toBeNull();
    expect(chatErrorStatus(undefined)).toBeNull();
  });
});
