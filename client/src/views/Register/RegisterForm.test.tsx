import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import { RegisterForm } from './index';

const r = messages.auth.register;

function setup(next = '/') {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <RegisterForm next={next} />
    </NextIntlClientProvider>,
  );
  return userEvent.setup({ delay: null });
}

const emailInput = () => screen.getByLabelText(messages.auth.email);
const passwordInput = () => screen.getByLabelText(messages.auth.password, { selector: 'input' });
const confirmInput = () => screen.getByLabelText(r.confirmPassword, { selector: 'input' });
const submit = () => screen.getByRole('button', { name: r.submit });

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  values: { email?: string; password?: string; confirm?: string } = {},
) {
  const email = values.email ?? 'an@example.com';
  const password = values.password ?? 'matkhau2026';
  await user.type(emailInput(), email);
  await user.type(passwordInput(), password);
  await user.type(confirmInput(), values.confirm ?? password);
}

beforeEach(() => {
  apiFetch.mockReset();
  replace.mockReset();
  refresh.mockReset();
});

describe('RegisterForm', () => {
  it('submits once on a double click; the button is disabled and aria-busy while pending', async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((res) => (resolve = res)));
    const user = setup();
    await fill(user);
    await user.dblClick(submit());
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'an@example.com', password: 'matkhau2026' }),
    });
    const button = screen.getByRole('button', { name: r.submitting });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    resolve({});
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(refresh).toHaveBeenCalled();
  });

  it('marks rules 1 and 2 ok while typing a valid password', async () => {
    const user = setup();
    await user.type(passwordInput(), 'matkhau2026');
    const rule = (text: string) => screen.getByText(text).closest('li');
    expect(rule(r.ruleLength)).toHaveAttribute('data-ok', 'true');
    expect(rule(r.ruleLetterDigit)).toHaveAttribute('data-ok', 'true');
  });

  it('marks the rules not ok for a short digits-only password', async () => {
    const user = setup();
    await user.type(passwordInput(), '123');
    expect(screen.getByText(r.ruleLength).closest('li')).toHaveAttribute('data-ok', 'false');
    expect(screen.getByText(r.ruleLetterDigit).closest('li')).toHaveAttribute('data-ok', 'false');
  });

  it('shows the mismatch error linked via aria-describedby and sends no request', async () => {
    const user = setup();
    await fill(user, { confirm: 'matkhau202' });
    await user.click(submit());
    const confirm = confirmInput();
    expect(confirm).toHaveAttribute('aria-invalid', 'true');
    const describedBy = confirm.getAttribute('aria-describedby') ?? '';
    const message = screen.getByText(r.mismatch);
    expect(describedBy.split(' ')).toContain(message.id);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('shows the mismatch as soon as the confirm field is left, and clears it on typing', async () => {
    const user = setup();
    await user.type(passwordInput(), 'matkhau2026');
    await user.type(confirmInput(), 'matkhau202');
    expect(screen.queryByText(r.mismatch)).toBeNull();
    await user.tab();
    expect(screen.getByText(r.mismatch)).toBeInTheDocument();
    await user.type(confirmInput(), '6');
    expect(screen.queryByText(r.mismatch)).toBeNull();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('shows shared-rule validation errors under the field without a request', async () => {
    const user = setup();
    await fill(user, { email: 'khong-phai-email', password: 'abc' });
    await user.click(submit());
    expect(apiFetch).not.toHaveBeenCalled();
    expect(emailInput()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(messages.errors.EMAIL_INVALID)).toBeInTheDocument();
    expect(screen.getByText(messages.errors.PASSWORD_TOO_SHORT)).toBeInTheDocument();
    expect(emailInput()).toHaveFocus();
  });

  it('on 409 shows the email error under the email field with a link to /login', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(409, { code: 'AUTH_EMAIL_TAKEN' }));
    const user = setup();
    await fill(user);
    await user.click(submit());
    const message = await screen.findByText(messages.errors.AUTH_EMAIL_TAKEN);
    expect(emailInput()).toHaveAttribute('aria-invalid', 'true');
    expect((emailInput().getAttribute('aria-describedby') ?? '').split(' ')).toContain(
      message.closest('[id]')?.id,
    );
    const link = within(message.closest('p') as HTMLElement).getByRole('link', {
      name: r.emailTakenLink,
    });
    expect(link).toHaveAttribute('href', '/login');
    expect(submit()).toBeEnabled();
  });

  it('on 400 VALIDATION_FAILED maps server field codes onto the inputs', async () => {
    apiFetch.mockRejectedValueOnce(
      new ApiError(400, {
        code: 'VALIDATION_FAILED',
        fields: { password: 'PASSWORD_SAME_AS_EMAIL' },
      }),
    );
    const user = setup();
    await fill(user);
    await user.click(submit());
    expect(await screen.findByText(messages.errors.PASSWORD_SAME_AS_EMAIL)).toBeInTheDocument();
    expect(passwordInput()).toHaveAttribute('aria-invalid', 'true');
  });

  it('on a network error shows an alert and re-enables submit', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, null));
    const user = setup();
    await fill(user);
    await user.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.NETWORK);
    expect(submit()).toBeEnabled();
  });

  it('on 429 shows the wait time', async () => {
    apiFetch.mockRejectedValueOnce(
      new ApiError(429, { code: 'RATE_LIMITED', retryAfterSeconds: 42 }),
    );
    const user = setup();
    await fill(user);
    await user.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent('42');
  });

  it('uses new-password autocomplete and toggles visibility of each password field', async () => {
    const user = setup();
    expect(passwordInput()).toHaveAttribute('autocomplete', 'new-password');
    expect(confirmInput()).toHaveAttribute('autocomplete', 'new-password');
    const toggles = screen.getAllByRole('button', { name: messages.auth.showPassword });
    expect(toggles).toHaveLength(2);
    await user.click(toggles[0]);
    expect(passwordInput()).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: messages.auth.hidePassword })).toBeInTheDocument();
    expect(confirmInput()).toHaveAttribute('type', 'password');
  });
});
