import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import AppError from './error';

describe('(app) error boundary', () => {
  it('says the page failed and retries on click', async () => {
    const reset = vi.fn();
    render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <AppError error={new Error('boom')} reset={reset} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(messages.app.errorTitle);
    await userEvent.click(screen.getByRole('button', { name: messages.app.sessionRetry }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
