import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import type { ChatMessage } from '@/libs/chatTransport';
import { toolPart, waitingPart, writePart } from '@/test/chat';
import { AssistantMessage } from './index';

function msg(
  text: string,
  metadata: Partial<NonNullable<ChatMessage['metadata']>> = {},
): ChatMessage {
  return {
    id: 'm1',
    role: 'assistant',
    parts: text ? [{ type: 'text', text }] : [],
    metadata: { modelId: 'gemini-flash-lite', status: 'complete', ...metadata },
  };
}

function setup(
  message: ChatMessage,
  props: Partial<React.ComponentProps<typeof AssistantMessage>> = {},
) {
  const onRegenerate = vi.fn();
  const onRetry = vi.fn();
  const onSwitchModel = vi.fn();
  const view = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <AssistantMessage
        message={message}
        provider="gemini"
        modelLabel="Gemini Flash Lite"
        isLast
        streaming={false}
        onRegenerate={onRegenerate}
        onRetry={onRetry}
        onSwitchModel={onSwitchModel}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { ...view, onRegenerate, onRetry, onSwitchModel, user: userEvent.setup({ delay: null }) };
}

describe('AssistantMessage', () => {
  it('has the provider rail and names the model next to it', () => {
    const { container } = setup(msg('Chào bạn'));
    const rail = container.querySelector('[data-rail]');
    expect(rail).toHaveAttribute('data-provider', 'gemini');
    expect(rail?.className).toContain('bg-provider-gemini');
    expect(screen.getByText('Gemini Flash Lite · Gemini')).toBeInTheDocument();
    expect(screen.getByText('Chào bạn')).toBeInTheDocument();
  });

  it('offers regenerate only on the last message', async () => {
    const last = setup(msg('a'));
    await last.user.click(screen.getByRole('button', { name: messages.chat.regenerate }));
    expect(last.onRegenerate).toHaveBeenCalledTimes(1);
    last.unmount();

    setup(msg('a'), { isLast: false });
    expect(screen.queryByRole('button', { name: messages.chat.regenerate })).toBeNull();
    // copy stays available on every reply
    expect(screen.getByRole('button', { name: messages.chat.copyReply })).toBeInTheDocument();
  });

  it('copies the reply text', async () => {
    const { user } = setup(msg('**đậm** chữ'));
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(screen.getByRole('button', { name: messages.chat.copyReply }));
    expect(writeText).toHaveBeenCalledWith('**đậm** chữ');
  });

  it('shows "Đã dừng" and regenerate for a stopped, empty reply', () => {
    setup(msg('', { status: 'stopped' }));
    expect(screen.getByText(messages.chat.stopped)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.chat.regenerate })).toBeInTheDocument();
  });

  it('shows the error panel for a message stored with status error', async () => {
    const { onRetry, user } = setup(msg('', { status: 'error', errorCode: 'PROVIDER_TIMEOUT' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Gemini phản hồi quá lâu');
    await user.click(screen.getByRole('button', { name: messages.chat.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('lets a live error override the stored status and keeps the old text', () => {
    setup(msg('Câu trả lời cũ'), {
      failure: { code: 'PROVIDER_RATE_LIMITED', provider: 'Gemini' },
    });
    expect(screen.getByText('Câu trả lời cũ')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Gemini đã hết hạn mức miễn phí');
  });

  it('shows thinking dots before the first token and a status line while streaming', () => {
    const { container } = setup(msg(''), { streaming: true });
    expect(container.querySelector('[data-thinking-dots]')).not.toBeNull();
    expect(screen.getByText('Gemini Flash Lite đang trả lời…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.chat.regenerate })).toBeNull();
  });

  it('drops the dots once text has started', () => {
    const { container } = setup(msg('Xin'), { streaming: true });
    expect(container.querySelector('[data-thinking-dots]')).toBeNull();
    expect(screen.getByText('Xin')).toBeInTheDocument();
  });

  it('falls back to a neutral rail when the model left the catalogue', () => {
    const { container } = setup(msg('x'), { provider: null, modelLabel: 'old-model' });
    expect(container.querySelector('[data-rail]')).not.toHaveAttribute('data-provider');
    expect(screen.getByText('old-model')).toBeInTheDocument();
  });

  describe('with app steps', () => {
    const parts = (...list: ChatMessage['parts']): ChatMessage => ({ ...msg(''), parts: list });
    const step = { type: 'step-start' } as const;
    const say = (text: string) => ({ type: 'text', text }) as const;
    const dots = (c: HTMLElement) => c.querySelector('[data-thinking-dots]');

    it('shows text and steps in the order they came', () => {
      const { container } = setup(
        parts(step, say('Để mình xem.'), toolPart(), step, say('**Xong** rồi.')),
      );
      expect(container.querySelector('article')).toHaveTextContent(
        /Để mình xem\..*DeepWiki · Hỏi về repo.*Xong rồi\./,
      );
      expect(container.querySelector('strong')).toHaveTextContent('Xong');
    });

    it('copies only the text', async () => {
      const { user } = setup(parts(step, say('Trước'), toolPart(), step, say('Sau')));
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      await user.click(screen.getByRole('button', { name: messages.chat.copyReply }));
      expect(writeText).toHaveBeenCalledWith('Trước\n\nSau');
    });

    it('shows the dots after a finished step, not while one runs or text is coming', () => {
      const running = toolPart({ toolCallId: 'c2', state: 'input-available', output: undefined });
      const done = setup(parts(step, say('Xem đã'), toolPart(), step), { streaming: true });
      expect(dots(done.container)).not.toBeNull();
      done.unmount();
      const busy = setup(parts(step, toolPart(), running), { streaming: true });
      expect(dots(busy.container)).toBeNull();
      busy.unmount();
      const writing = setup(parts(step, toolPart(), step, say('Đây')), { streaming: true });
      expect(dots(writing.container)).toBeNull();
    });

    it('shows the steps and "Đã dừng" for a stopped answer without text', () => {
      const { container } = setup({
        ...parts(step, toolPart({ state: 'output-error', output: undefined, errorText: 'x' })),
        metadata: { modelId: 'gemini-flash-lite', status: 'stopped' },
      });
      expect(screen.getByRole('button', { name: /DeepWiki.*không chạy được/ })).toBeVisible();
      expect(screen.getByText(messages.chat.stopped)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: messages.chat.copyReply })).toBeNull();
      expect(dots(container)).toBeNull();
    });

    it('announces no step by itself', () => {
      const { container } = setup(parts(step, toolPart()), { streaming: true });
      expect(container.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    });
  });
});

describe('AssistantMessage: tools that need the user', () => {
  const withParts = (
    parts: ChatMessage['parts'],
    status: NonNullable<ChatMessage['metadata']>['status'] = 'complete',
  ): ChatMessage => ({ ...msg('', { status }), parts });
  const lost = (over: object = {}, info: object = {}) =>
    writePart(
      { state: 'output-error', output: undefined, errorText: 'raw', ...over },
      { outcome: 'needs_auth', ...info },
    );
  const approvals = () => ({ choices: new Map<string, boolean>(), choose: vi.fn() });

  it('a lost app is named once in an answer, each app by itself', () => {
    const message = withParts([
      lost(),
      lost({ toolCallId: 'w2' }),
      lost({ toolCallId: 'w3' }, { pluginId: 'i-linear', plugin: 'Linear' }),
    ]);
    render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <QueryClientProvider client={new QueryClient()}>
          <AssistantMessage
            message={message}
            provider="gemini"
            modelLabel="M"
            isLast
            streaming={false}
            onRegenerate={vi.fn()}
            onRetry={vi.fn()}
          />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getAllByText('Notion đã mất kết nối')).toHaveLength(1);
    expect(screen.getAllByText('Linear đã mất kết nối')).toHaveLength(1);
    // Every use of an app stays visible.
    expect(screen.getByRole('button', { name: /không chạy được/ })).toBeInTheDocument();
  });

  it('has a box only in the last answer, once it has ended', () => {
    const message = withParts([waitingPart()], 'waiting');
    const last = setup(message, { approvals: approvals() });
    expect(screen.getByRole('button', { name: 'Cho phép' })).toBeInTheDocument();
    last.unmount();
    const older = setup(message, { approvals: approvals(), isLast: false });
    expect(screen.queryByRole('button', { name: 'Cho phép' })).toBeNull();
    // Nobody has declined it: the message after it may not even arrive.
    expect(screen.getByRole('button', { name: /đang chờ bạn/ })).toBeInTheDocument();
    older.unmount();
    setup(message, { approvals: approvals(), streaming: true });
    expect(screen.queryByRole('button', { name: 'Cho phép' })).toBeNull();
  });

  it('copies the text only', async () => {
    const { user } = setup(
      withParts([{ type: 'text', text: 'chữ' }, writePart(), waitingPart({ toolCallId: 'w2' })]),
      { approvals: approvals() },
    );
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(screen.getByRole('button', { name: messages.chat.copyReply }));
    expect(writeText).toHaveBeenCalledWith('chữ');
  });
});
