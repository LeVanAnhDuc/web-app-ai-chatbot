import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { ErrorPanel } from './error-panel';

function setup(code: React.ComponentProps<typeof ErrorPanel>['code'], provider = 'Gemini') {
  const onRetry = vi.fn();
  const onSwitchModel = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ErrorPanel code={code} provider={provider} onRetry={onRetry} onSwitchModel={onSwitchModel} />
    </NextIntlClientProvider>,
  );
  return { onRetry, onSwitchModel, user: userEvent.setup({ delay: null }) };
}

describe('ErrorPanel', () => {
  it.each([
    ['PROVIDER_RATE_LIMITED', 'Gemini đã hết hạn mức miễn phí'],
    ['PROVIDER_TIMEOUT', 'Gemini phản hồi quá lâu'],
    ['PROVIDER_UNAVAILABLE', 'Gemini đang không phản hồi'],
  ] as const)('%s shows its title with the provider label and body', (code, title) => {
    setup(code);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent(messages.errorBodies[code]);
  });

  it('retries and offers another model', async () => {
    const { onRetry, onSwitchModel, user } = setup('PROVIDER_RATE_LIMITED');
    await user.click(screen.getByRole('button', { name: messages.chat.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: messages.chat.switchModel }));
    expect(onSwitchModel).toHaveBeenCalledTimes(1);
  });

  it.each(['MESSAGE_EMPTY', 'MESSAGE_TOO_LONG', 'MODEL_UNAVAILABLE', 'VALIDATION_FAILED'] as const)(
    '%s has no retry button',
    (code) => {
      setup(code);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: messages.chat.retry })).toBeNull();
    },
  );

  it('does not offer a model switch for a non-provider error', () => {
    setup('NETWORK');
    expect(screen.getByRole('alert')).toHaveTextContent(messages.errors.NETWORK);
    expect(screen.getByRole('button', { name: messages.chat.retry })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.chat.switchModel })).toBeNull();
  });
});
