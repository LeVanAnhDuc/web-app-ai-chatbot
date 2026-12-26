import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ColumnsIcon } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { Composer } from './index';

function setup(props: Partial<React.ComponentProps<typeof Composer>> = {}) {
  const onSend = vi.fn();
  const onStop = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <Composer
          onSend={onSend}
          onStop={onStop}
          streaming={false}
          disabled={false}
          belowSlot={<span>picker</span>}
          web={{ on: false, blocked: null, onChange: vi.fn() }}
          files={{ files: [], blocked: false, add: vi.fn(), remove: vi.fn() }}
          menuItems={[]}
          {...props}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  const textbox = screen.getByRole('textbox', { name: messages.chat.composerLabel });
  return { onSend, onStop, textbox, user: userEvent.setup({ delay: null }) };
}

describe('Composer', () => {
  it('sends on Enter and clears the box', async () => {
    const { onSend, textbox, user } = setup();
    await user.type(textbox, 'xin chào{Enter}');
    expect(onSend).toHaveBeenCalledWith('xin chào', null);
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
    expect(onSend).toHaveBeenCalledWith('xin', null);
  });

  it('shows the send button only once there is text', async () => {
    const { onSend, textbox, user } = setup();
    const send = () => screen.queryByRole('button', { name: messages.chat.send });
    expect(send()).toBeNull();
    await user.type(textbox, '   {Enter}');
    expect(onSend).not.toHaveBeenCalled();
    expect(send()).toBeNull();
    await user.type(textbox, 'a');
    expect(send()).toBeEnabled();
    // The button appearing must not take the focus away from what is being typed.
    expect(textbox).toHaveFocus();
    await user.clear(textbox);
    expect(send()).toBeNull();
  });

  it('hands the focus back to the box when the pressed button disappears', async () => {
    const { onSend, textbox, user } = setup();
    await user.type(textbox, 'xin chào');
    await user.click(screen.getByRole('button', { name: messages.chat.send }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(textbox).toHaveFocus();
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

  it('caps the textarea at 8 lines (plus its padding) then scrolls', () => {
    const { textbox } = setup();
    expect(textbox.style.maxHeight).toBe('226px');
    expect(textbox.className).toContain('overflow-y-auto');
  });

  it('is one row: plus button, web, text, send, all anchored to the bottom', async () => {
    const { textbox, user } = setup();
    await user.type(textbox, 'a');
    const plus = screen.getByRole('button', { name: messages.chat.add });
    const row = plus.parentElement!;
    const send = screen.getByRole('button', { name: messages.chat.send });
    const web = screen.getByRole('button', { name: messages.chat.web.toggle });
    expect(Array.from(row.children)).toEqual([plus, web, textbox.parentElement, send]);
    expect(row.className).toContain('items-end');
  });

  it('keeps the stop button there with an empty box while answering', () => {
    setup({ streaming: true });
    expect(screen.getByRole('button', { name: messages.chat.stop })).toBeInTheDocument();
  });

  it('renders the slot below the box, not inside it', () => {
    setup();
    const row = screen.getByRole('button', { name: messages.chat.add }).parentElement;
    expect(row).not.toContainElement(screen.getByText('picker'));
  });

  it('runs a plus menu item and gives the focus back to the box, keeping the draft', async () => {
    const onSelect = vi.fn();
    const { textbox, user } = setup({
      menuItems: [
        { id: 'x', icon: ColumnsIcon, label: 'Mục X', hint: 'Gợi ý X', onSelect },
        { id: 'y', icon: ColumnsIcon, label: 'Mục Y', hint: 'Lý do', disabled: true, onSelect },
      ],
    });
    await user.type(textbox, 'dở dang');
    await user.click(screen.getByRole('button', { name: messages.chat.add }));
    expect(await screen.findByRole('menuitem', { name: /Mục Y/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    const item = screen.getByRole('menuitem', { name: /Mục X/ });
    expect(item).toHaveTextContent('Gợi ý X');
    await user.click(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(textbox).toHaveValue('dở dang');
    await waitFor(() => expect(textbox).toHaveFocus());
  });

  it('returns the focus to the plus button when its menu is dismissed', async () => {
    const { user } = setup({
      menuItems: [{ id: 'x', icon: ColumnsIcon, label: 'Mục X', hint: 'h', onSelect: vi.fn() }],
    });
    const plus = screen.getByRole('button', { name: messages.chat.add });
    await user.click(plus);
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(plus).toHaveFocus());
  });
});
