import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { RenameInput } from './rename-input';

function setup(initial = 'Tên cũ') {
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <RenameInput initial={initial} onSubmit={onSubmit} onCancel={onCancel} />
      <button type="button">elsewhere</button>
    </NextIntlClientProvider>,
  );
  const input = screen.getByRole('textbox', { name: 'Tên cuộc chat' }) as HTMLInputElement;
  return { onSubmit, onCancel, input, user: userEvent.setup({ delay: null }) };
}

describe('RenameInput', () => {
  it('is focused with its text selected, and does not truncate input', () => {
    const { input } = setup('Tên cũ');
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('Tên cũ'.length);
    expect(input).not.toHaveAttribute('maxlength');
  });

  it('a 101-character paste is submitted whole, never truncated', async () => {
    const { input, user, onSubmit } = setup();
    await user.clear(input);
    await user.click(input);
    await user.paste('x'.repeat(101));
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('x'.repeat(101));
  });

  it('Enter submits the normalized title once (the unmount blur does not resubmit)', async () => {
    const { input, user, onSubmit, onCancel } = setup();
    await user.clear(input);
    await user.type(input, '  Tên   mới  {Enter}');
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('Tên mới');
    expect(onCancel).not.toHaveBeenCalled();
    input.blur();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('blur saves', async () => {
    const { input, user, onSubmit } = setup();
    await user.clear(input);
    await user.type(input, 'Khác');
    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('Khác');
  });

  it('Escape cancels without submitting, even though blur follows', async () => {
    const { input, user, onSubmit, onCancel } = setup();
    await user.clear(input);
    await user.type(input, 'Khác{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    input.blur();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('whitespace only cancels, no submit', async () => {
    const { input, user, onSubmit, onCancel } = setup();
    await user.clear(input);
    await user.type(input, '   {Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('an unchanged title cancels, no submit', async () => {
    const { user, onSubmit, onCancel } = setup('Giữ nguyên');
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
