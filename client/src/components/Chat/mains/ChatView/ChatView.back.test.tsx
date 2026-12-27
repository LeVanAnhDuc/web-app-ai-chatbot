import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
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
const msg = (id: string): ChatMessage => ({
  id,
  role: id.startsWith('a') ? 'assistant' : 'user',
  parts: [{ type: 'text', text: `tin ${id}` }],
  ...(id.startsWith('a') ? { metadata: { modelId: MODEL.id, status: 'complete' as const } } : {}),
});
const STREAM = [
  { type: 'start', messageId: 'a2' },
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: 'tin a2' },
  { type: 'text-end', id: 't' },
  { type: 'finish' },
]
  .map((c) => `data: ${JSON.stringify(c)}\n\n`)
  .join('');

let stored: string[];
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) =>
    url.endsWith('/chat')
      ? new Response(STREAM, {
          headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
        })
      : new Response(JSON.stringify({ messages: stored.map(msg), olderCursor: null })),
  );
  vi.stubGlobal('fetch', withUsage(fetchMock));
});
afterEach(() => vi.unstubAllGlobals());

const open = (id: string, initial: string[]) =>
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatView
          id={id}
          initialMessages={initial.map(msg)}
          initialOlderCursor={null}
          initialTitle="T"
          isNew={false}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
const send = async () => {
  await userEvent.type(
    screen.getByRole('textbox', { name: messages.chat.composerLabel }),
    'mới{Enter}',
  );
  await screen.findByText('tin a2');
};
const reads = () => fetchMock.mock.calls.filter((c) => !String(c[0]).endsWith('/chat'));

// Next hands back the page as it was first loaded on back/forward, however old it is.
describe('ChatView: opened again with the messages it first had (browser Back)', () => {
  it('shows what is stored when this tab changed the conversation since', async () => {
    const id = crypto.randomUUID();
    const first = open(id, ['u1', 'a1']);
    await send();
    first.unmount();

    stored = ['u9', 'a2'];
    open(id, ['u1', 'a1']);
    await screen.findByText('tin u9');
    expect(screen.queryByText('tin u1')).toBeNull();
  });

  it('also when the response was lost: the server may have stored it', async () => {
    const id = crypto.randomUUID();
    const serve = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    const first = open(id, ['u1', 'a1']);
    await userEvent.type(
      screen.getByRole('textbox', { name: messages.chat.composerLabel }),
      'mới{Enter}',
    );
    await screen.findByRole('alert');
    first.unmount();

    fetchMock.mockImplementation(serve);
    stored = ['u9', 'a9'];
    open(id, ['u1', 'a1']);
    await screen.findByText('tin u9');
  });

  it('does not ask when nothing was sent from here', async () => {
    const id = crypto.randomUUID();
    open(id, ['u1', 'a1']).unmount();
    open(id, ['u1', 'a1']);
    expect(reads()).toHaveLength(0);
  });

  it('leaves a message sent before the stored ones arrive alone', async () => {
    const id = crypto.randomUUID();
    const first = open(id, ['u1', 'a1']);
    await send();
    first.unmount();

    let answer: (res: Response) => void = () => {};
    const serve = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string) =>
      url.endsWith('/chat') ? serve(url) : new Promise<Response>((r) => (answer = r)),
    );
    open(id, ['u1', 'a1']);
    await send();
    answer(new Response(JSON.stringify({ messages: ['u9', 'a9'].map(msg), olderCursor: null })));
    await waitFor(() => expect(reads()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('tin a2')).toBeInTheDocument();
    expect(screen.queryByText('tin u9')).toBeNull();
  });
});
