import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import type { ChatMessage } from '@/lib/chat-transport';
import { AssistantMessage } from './assistant-message';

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
});
