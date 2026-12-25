import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PASSWORD_MAX } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const { apiFetch, replace, refresh } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/libs/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh }) }));

import { ApiError } from '@/libs/api';
import { LoginForm } from './index';

function setup(next = '/') {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <LoginForm next={next} />
    </NextIntlClientProvider>,
  );
  return userEvent.setup({ delay: null });
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>, password = 'matkhau2026') {
  await user.type(screen.getByLabelText(messages.auth.email), 'An@Example.com');
  await user.type(screen.getByLabelText(messages.auth.password), password);
  await user.click(screen.getByRole('button', { name: messages.auth.login.submit }));
}

beforeEach(() => {
  apiFetch.mockReset();
  replace.mockReset();
  refresh.mockReset();
});

describe('LoginForm', () => {
  it('posts the normalised email, then replaces to the safe next and refreshes', async () => {
    apiFetch.mockResolvedValueOnce({ user: { id: '1' } });
    const user = setup('/c/1?x=1');
    await fillAndSubmit(user);
    expect(apiFetch).toHaveBeenCalledWith('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'an@example.com', password: 'matkhau2026' }),
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/c/1?x=1'));
    expect(refresh).toHaveBeenCalled();
  });

  it('refuses an unsafe next and goes to /', async () => {
    apiFetch.mockResolvedValueOnce({});
    const user = setup('//evil.com');
    await fillAndSubmit(user);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  });

  it('on 401 shows the generic alert, keeps the email, empties and focuses the password', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(401, { code: 'AUTH_INVALID_CREDENTIALS' }));
    const user = setup();
    await fillAndSubmit(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(messages.auth.login.errorTitle);
    expect(alert).toHaveTextContent(messages.auth.login.invalidCredentials);
    expect(screen.getByLabelText(messages.auth.email)).toHaveValue('An@Example.com');
    const password = screen.getByLabelText(messages.auth.password);
    expect(password).toHaveValue('');
    expect(password).toHaveFocus();
    expect(password).toHaveAttribute('aria-invalid', 'true');
    await user.type(password, 'x');
    expect(password).not.toHaveAttribute('aria-invalid');
  });

  it('on a network error shows the network alert and re-enables submit', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, null));
    const user = setup();
    await fillAndSubmit(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.NETWORK);
    expect(screen.getByRole('button', { name: messages.auth.login.submit })).toBeEnabled();
  });

  it('on 429 shows the wait time', async () => {
    apiFetch.mockRejectedValueOnce(
      new ApiError(429, { code: 'RATE_LIMITED', retryAfterSeconds: 42 }),
    );
    const user = setup();
    await fillAndSubmit(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('42');
  });

  it('only requires non-empty fields and sends no request when one is empty', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: messages.auth.login.submit }));
    expect(apiFetch).not.toHaveBeenCalled();
    const email = screen.getByLabelText(messages.auth.email);
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveFocus();
    expect(email.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getAllByText(messages.errors.REQUIRED)).toHaveLength(2);
  });

  it('rejects a password over the shared maximum without sending a request', async () => {
    const user = setup();
    await user.type(screen.getByLabelText(messages.auth.email), 'a@b.co');
    await user.click(screen.getByLabelText(messages.auth.password));
    await user.paste('x'.repeat(PASSWORD_MAX + 1));
    await user.click(screen.getByRole('button', { name: messages.auth.login.submit }));
    expect(apiFetch).not.toHaveBeenCalled();
    const password = screen.getByLabelText(messages.auth.password);
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveFocus();
    expect(screen.getByText(messages.errors.PASSWORD_TOO_LONG)).toBeInTheDocument();
  });

  it('maps a server VALIDATION_FAILED onto the fields', async () => {
    apiFetch.mockRejectedValueOnce(
      new ApiError(400, {
        code: 'VALIDATION_FAILED',
        fields: { email: 'EMAIL_INVALID', password: 'PASSWORD_TOO_LONG' },
      }),
    );
    const user = setup();
    await fillAndSubmit(user);
    expect(await screen.findByText(messages.errors.EMAIL_INVALID)).toBeInTheDocument();
    expect(screen.getByText(messages.errors.PASSWORD_TOO_LONG)).toBeInTheDocument();
    expect(screen.getByLabelText(messages.auth.email)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(messages.auth.email)).toHaveFocus();
  });

  it('does not submit twice on a double click and marks the button busy', async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const user = setup();
    await user.type(screen.getByLabelText(messages.auth.email), 'a@b.co');
    await user.type(screen.getByLabelText(messages.auth.password), 'x');
    await user.dblClick(screen.getByRole('button', { name: messages.auth.login.submit }));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const button = screen.getByRole('button', { name: messages.auth.login.submitting });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    resolve({});
  });

  it('has the right autocomplete attributes and toggles password visibility', async () => {
    const user = setup();
    expect(screen.getByLabelText(messages.auth.email)).toHaveAttribute('autocomplete', 'email');
    const password = screen.getByLabelText(messages.auth.password);
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: messages.auth.showPassword }));
    expect(password).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: messages.auth.hidePassword }));
    expect(password).toHaveAttribute('type', 'password');
  });
});
