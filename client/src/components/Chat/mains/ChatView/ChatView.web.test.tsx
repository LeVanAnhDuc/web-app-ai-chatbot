import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import type { ChatMessage } from '@/libs/chatTransport';

const MODEL: ModelInfo = {
  id: 'm1',
  provider: 'gemini',
  label: 'Model m1',
  descriptionKey: 'models.gemini-flash-lite.description',
};
let chosen: ModelInfo = MODEL;
vi.mock('@/hooks/useModels', () => ({
  useModels: () => ({
    models: [chosen],
    voice: { listen: false, speak: false },
    status: 'ready',
    retry: vi.fn(),
  }),
  useSelectedModel: () => [chosen, vi.fn()],
}));

import { ChatView } from './index';
import { withUsage } from '@/test/chat';

const t = messages.chat;
const bodies: { webSearch?: boolean }[] = [];

beforeEach(() => {
  chosen = MODEL;
  bodies.length = 0;
  vi.stubGlobal(
    'fetch',
    withUsage(
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (!url.endsWith('/chat')) return new Response('{"plugins":[]}');
        bodies.push(JSON.parse(String(init.body)));
        const chunks = [
          { type: 'start', messageId: crypto.randomUUID() },
          { type: 'text-start', id: 't' },
          { type: 'text-delta', id: 't', delta: 'đáp' },
          { type: 'text-end', id: 't' },
          { type: 'finish' },
        ];
        return new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''), {
          headers: { 'content-type': 'text/event-stream' },
        });
      }),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

function setup(props: Partial<React.ComponentProps<typeof ChatView>> = {}) {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatView
          id={crypto.randomUUID()}
          initialMessages={[]}
          initialOlderCursor={null}
          initialTitle={null}
          isNew
          {...props}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return userEvent.setup({ delay: null });
}
const toggle = () => screen.getByRole('button', { name: t.web.toggle });
const send = async (user: ReturnType<typeof userEvent.setup>, n: number) => {
  await user.type(screen.getByRole('textbox', { name: t.composerLabel }), 'hỏi{Enter}');
  await waitFor(() => expect(bodies).toHaveLength(n));
  await waitFor(() => expect(screen.getAllByText('đáp')).toHaveLength(n));
};

describe('ChatView: web search (FR-35)', () => {
  it('is off at first and tells the server what was chosen', async () => {
    const user = setup();
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    await send(user, 1);
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    await send(user, 2);
    expect(bodies.map((b) => b.webSearch)).toEqual([false, true]);
  });

  it('opens as the conversation was left', () => {
    setup({ isNew: false, initialWebSearch: true });
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
  });

  it('is locked for a chat-only model', async () => {
    chosen = { ...MODEL, chatOnly: true };
    const user = setup({ initialWebSearch: true });
    expect(toggle()).toHaveAttribute('aria-disabled', 'true');
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
  });

  it('lists the pages under the answer', () => {
    const answer = {
      id: 'a1',
      role: 'assistant',
      metadata: { modelId: 'm1', status: 'complete' },
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'web_search',
          toolCallId: 'c1',
          state: 'output-available',
          input: { query: 'vàng' },
          output: 'Title: Giá vàng\nURL: https://www.bao.vn/vang\nHighlights:\nx',
          toolMetadata: { pluginId: 'web', plugin: 'Tìm web', label: 'Tìm kiếm', access: 'read' },
        },
        { type: 'text', text: 'Theo [báo](https://www.bao.vn/vang).' },
      ],
    } as unknown as ChatMessage;
    const question: ChatMessage = {
      id: 'u1',
      role: 'user',
      parts: [{ type: 'text', text: 'hỏi' }],
    };
    setup({ isNew: false, initialMessages: [question, answer] });
    const link = screen.getByRole('link', { name: /Giá vàng/ });
    expect(link).toHaveAttribute('href', 'https://www.bao.vn/vang');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(screen.getByRole('region', { name: t.web.sources })).toContainElement(link);
  });
});
