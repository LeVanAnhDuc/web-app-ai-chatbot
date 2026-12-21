import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { Composer } from './composer';

function setup(props: Partial<React.ComponentProps<typeof Composer>> = {}) {
  const onSend = vi.fn();
  const onStop = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <Composer
        onSend={onSend}
        onStop={onStop}
        streaming={false}
        disabled={false}
        pickerSlot={<span>picker</span>}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  const textbox = screen.getByRole('textbox', { name: messages.chat.composerLabel });
  return { onSend, onStop, textbox, user: userEvent.setup({ delay: null }) };
}

describe('Composer', () => {
  it('sends on Enter and clears the box', async () => {
    const { onSend, textbox, user } = setup();
    await user.type(textbox, 'xin chào{Enter}');
    expect(onSend).toHaveBeenCalledWith('xin chào');
    expect(textbox).toHaveValue('');
  });

  it('inserts a newline on Shift+Enter and does not send', async () => {
    const { onSend, textbox, user } = setup();
    await user.type(textbox, 'a{Shift>}{Enter}{/Shift}b');
    expect(onSend).not.toHaveBeenCalled();
    expect(textbox).toHaveValue('a\nb');
  });

  it('does not send while an IME composition is active (isComposing)', () => {
    const { onSend, textbox } = setup();
    fireEvent.change(textbox, { target: { value: 'xin' } });
    fireEvent.keyDown(textbox, { key: 'Enter', isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
    expect(textbox).toHaveValue('xin');
  });

  it('does not send for keyCode 229 (Safari / Android IME Enter)', () => {
    const { onSend, textbox } = setup();
    fireEvent.change(textbox, { target: { value: 'xin' } });
    fireEvent.keyDown(textbox, { key: 'Enter', keyCode: 229 });
    expect(onSend).not.toHaveBeenCalled();
    // The same Enter outside a composition does send.
    fireEvent.keyDown(textbox, { key: 'Enter', keyCode: 13 });
    expect(onSend).toHaveBeenCalledWith('xin');
  });

  it('ignores whitespace-only text and disables the send button', async () => {
    const { onSend, textbox, user } = setup();
    expect(screen.getByRole('button', { name: messages.chat.send })).toBeDisabled();
    await user.type(textbox, '   {Enter}');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: messages.chat.send })).toBeDisabled();
  });

  it('blocks a message over 20 000 characters and says why', () => {
    const { onSend, textbox } = setup();
    fireEvent.change(textbox, { target: { value: 'a'.repeat(20_001) } });
    expect(screen.getByRole('button', { name: messages.chat.send })).toBeDisabled();
    expect(screen.getByText(/tối đa 20\.000 ký tự/)).toBeInTheDocument();
    fireEvent.keyDown(textbox, { key: 'Enter', keyCode: 13 });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.change(textbox, { target: { value: 'a'.repeat(20_000) } });
    expect(screen.getByRole('button', { name: messages.chat.send })).toBeEnabled();
    expect(screen.queryByText(/tối đa/)).toBeNull();
  });

  it('does not send when disabled (no model)', async () => {
    const { onSend, textbox, user } = setup({ disabled: true });
    await user.type(textbox, 'hi{Enter}');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: messages.chat.send })).toBeDisabled();
  });

  it('turns into a stop button while streaming', async () => {
    const { onSend, onStop, textbox, user } = setup({ streaming: true });
    const stop = screen.getByRole('button', { name: messages.chat.stop });
    expect(stop).toBeEnabled();
    expect(screen.queryByRole('button', { name: messages.chat.send })).not.toBeInTheDocument();
    await user.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
    // Enter does not send a second message mid-stream and keeps the draft.
    await user.type(textbox, 'next{Enter}');
    expect(onSend).not.toHaveBeenCalled();
    expect(textbox).toHaveValue('next');
  });

  it('caps the textarea at 8 lines then scrolls', () => {
    const { textbox } = setup();
    expect(textbox.style.maxHeight).toBe('208px');
    expect(textbox.className).toContain('overflow-y-auto');
  });

  it('renders the picker slot', () => {
    setup();
    expect(screen.getByText('picker')).toBeInTheDocument();
  });
});
