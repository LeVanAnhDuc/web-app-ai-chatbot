import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import AppError from '@/app/(app)/error';

describe('(app) error boundary', () => {
  it('says the page failed and retries on click', async () => {
    const reset = vi.fn();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <AppError error={new Error('boom')} reset={reset} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(messages.app.errorTitle);
    await userEvent.click(screen.getByRole('button', { name: messages.app.sessionRetry }));
    expect(reset).toHaveBeenCalledTimes(1);
    // Logged for diagnosis, and the copy does not blame the server.
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }));
    expect(screen.getByRole('alert')).not.toHaveTextContent(/máy chủ/i);
    logged.mockRestore();
  });
});
