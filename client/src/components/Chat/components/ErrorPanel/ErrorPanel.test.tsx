import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { ErrorPanel } from './index';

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

  it('offers another model when this one was switched off', async () => {
    const { onSwitchModel, user } = setup('MODEL_UNAVAILABLE');
    await user.click(screen.getByRole('button', { name: messages.chat.switchModel }));
    expect(onSwitchModel).toHaveBeenCalledTimes(1);
  });

  it('does not offer a model switch for a non-provider error', () => {
    setup('NETWORK');
    expect(screen.getByRole('alert')).toHaveTextContent(messages.errors.NETWORK);
    expect(screen.getByRole('button', { name: messages.chat.retry })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.chat.switchModel })).toBeNull();
  });

  describe('QUOTA_EXCEEDED', () => {
    const show = (onSwitchModel?: () => void) =>
      render(
        <NextIntlClientProvider locale="vi" messages={messages}>
          <ErrorPanel
            code="QUOTA_EXCEEDED"
            provider="Gemini"
            model="Gemini Flash"
            onRetry={vi.fn()}
            onSwitchModel={onSwitchModel}
          />
        </NextIntlClientProvider>,
      );

    it('names the model and the local reset time, and offers only another model', async () => {
      const onSwitchModel = vi.fn();
      show(onSwitchModel);
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Bạn đã dùng hết hạn mức hôm nay của Gemini Flash');
      expect(alert).toHaveTextContent(
        'Hạn mức làm mới lúc 07:00. Bạn có thể gửi câu này bằng model khác.',
      );
      expect(screen.queryByRole('button', { name: messages.chat.retry })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: messages.chat.switchModel }));
      expect(onSwitchModel).toHaveBeenCalledTimes(1);
    });

    it('without another model it only says when', () => {
      show();
      expect(screen.getByText('Hạn mức làm mới lúc 07:00.')).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
    });
  });
});
