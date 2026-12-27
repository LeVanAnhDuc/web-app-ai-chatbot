import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { EditMessage } from './index';

const t = messages.chat;

function setup(props: Partial<React.ComponentProps<typeof EditMessage>> = {}) {
  const onCancel = vi.fn();
  const onSubmit = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <EditMessage
        initial="câu cũ"
        skillName={null}
        files={[]}
        laterCount={2}
        laterWrites={false}
        disabled={false}
        onCancel={onCancel}
        onSubmit={onSubmit}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: t.edit });
  const again = screen.getByRole('button', { name: t.sendAgain });
  return { onCancel, onSubmit, box, again, user: userEvent.setup({ delay: null }) };
}

describe('EditMessage', () => {
  it('opens on the old text, focused with the caret at the end', () => {
    const { box } = setup();
    expect(box).toHaveValue('câu cũ');
    expect(box).toHaveFocus();
    expect([box.selectionStart, box.selectionEnd]).toEqual([6, 6]);
  });

  it('says how many later messages go, and nothing when there is none', () => {
    const { box } = setup();
    expect(box).toHaveAccessibleDescription('2 tin phía sau sẽ bị xoá và hỏi lại.');
  });

  it('has no line about later messages when there is none', () => {
    setup({ laterCount: 0 });
    expect(screen.queryByText(/tin phía sau/)).toBeNull();
  });

  it('adds that work done in other apps stays as it is', () => {
    const { box } = setup({ laterWrites: true });
    expect(box).toHaveAccessibleDescription(
      '2 tin phía sau sẽ bị xoá và hỏi lại. Việc đã làm ở ứng dụng khác không được hoàn tác.',
    );
  });

  it('sends trimmed text on Enter and with the button; Shift+Enter breaks the line', async () => {
    const { box, again, onSubmit, user } = setup();
    await user.type(box, '{Shift>}{Enter}{/Shift}thêm  ');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(box).toHaveValue('câu cũ\nthêm  ');
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenLastCalledWith('câu cũ\nthêm', false, []);
    await user.click(again);
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('leaves an Enter or Esc that belongs to the input method alone', () => {
    const { box, onSubmit, onCancel } = setup();
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(box, { key: 'Escape', isComposing: true });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels with Esc and with the button', async () => {
    const { onCancel, user } = setup();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: t.editCancel }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['   ', messages.errors.MESSAGE_EMPTY],
    ['x'.repeat(20_001), 'Tin nhắn quá dài, tối đa 20.000 ký tự. Hãy rút gọn trước khi gửi.'],
  ])('refuses unusable text and says why', (value, reason) => {
    const { box, again, onSubmit } = setup();
    fireEvent.change(box, { target: { value } });
    expect(again).toBeDisabled();
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(box).toHaveAccessibleDescription(expect.stringContaining(reason));
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  const chip = () => screen.queryByRole('button', { name: 'Bỏ skill /dich' });

  it('shows the skill the message used and keeps it', async () => {
    const { box, onSubmit, user } = setup({ skillName: 'dich' });
    expect(chip()).toHaveTextContent('/dich');
    // Backspace inside the text is only an edit of the text.
    await user.type(box, '{Backspace}{Enter}');
    expect(onSubmit).toHaveBeenCalledWith('câu c', true, []);
  });

  it('drops the skill when the chip is pressed, back to the text', async () => {
    const { box, onSubmit, user } = setup({ skillName: 'dich' });
    await user.click(chip()!);
    expect(chip()).toBeNull();
    expect(box).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledWith('câu cũ', false, []);
  });

  it('drops the skill with Backspace at the start of the text', () => {
    const { box } = setup({ skillName: 'dich' });
    box.setSelectionRange(0, 0);
    fireEvent.keyDown(box, { key: 'Backspace', keyCode: 229 });
    expect(chip()).toBeInTheDocument();
    fireEvent.keyDown(box, { key: 'Backspace' });
    expect(chip()).toBeNull();
    expect(box).toHaveValue('câu cũ');
  });

  it('cannot send without a model', () => {
    const { again } = setup({ disabled: true });
    expect(again).toBeDisabled();
  });
});
