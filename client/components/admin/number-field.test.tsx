import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { NumberField } from './number-field';

function setup(initial: number | null = null) {
  const onChange = vi.fn();
  function Host() {
    const [value, setValue] = useState(initial);
    return (
      <>
        <label htmlFor="n">Trần</label>
        <NumberField
          id="n"
          value={value}
          unit="token"
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      </>
    );
  }
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <Host />
    </NextIntlClientProvider>,
  );
  const box = screen.getByRole<HTMLInputElement>('textbox', { name: 'Trần' });
  return { box, onChange, user: userEvent.setup({ delay: null }) };
}

/** Types at `at` instead of at the end. */
const typeAt = (
  user: ReturnType<typeof userEvent.setup>,
  box: HTMLInputElement,
  at: number,
  keys: string,
) => user.type(box, keys, { initialSelectionStart: at, initialSelectionEnd: at });

describe('NumberField', () => {
  it('groups thousands while typing', async () => {
    const { box, onChange, user } = setup();
    await user.type(box, '1240000');
    expect(box).toHaveValue('1.240.000');
    expect(onChange).toHaveBeenLastCalledWith(1_240_000);
  });

  it('is null when empty, and keeps a zero', async () => {
    const { box, onChange, user } = setup(5);
    await user.clear(box);
    expect(box).toHaveValue('');
    expect(onChange).toHaveBeenLastCalledWith(null);
    await user.type(box, '0');
    expect(box).toHaveValue('0');
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('refuses anything but digits and dots, typed or pasted', async () => {
    const { box, user } = setup();
    await user.type(box, '12a-e, ');
    expect(box).toHaveValue('12');
    await user.clear(box);
    await user.click(box);
    await user.paste('12a');
    expect(box).toHaveValue('');
    await user.paste('2.500.000');
    expect(box).toHaveValue('2.500.000');
  });

  it('leaves the caret where it was edited', async () => {
    const { box, user } = setup(15_000);
    await typeAt(user, box, 1, '2'); // 1|5.000
    expect(box).toHaveValue('125.000');
    expect(box.selectionStart).toBe(2);
    await user.keyboard('x');
    expect(box).toHaveValue('125.000');
    expect(box.selectionStart).toBe(2);
  });

  it('deletes the digit on the other side of a separator', async () => {
    const { box, user } = setup(12_345);
    await typeAt(user, box, 3, '{Backspace}'); // 12.|345
    expect(box).toHaveValue('1.345');
    expect(box.selectionStart).toBe(1);
    await typeAt(user, box, 1, '{Delete}'); // 1|.345
    expect(box).toHaveValue('145');
    expect(box.selectionStart).toBe(1);
  });

  it('says so when the number is above the maximum, and links the message', async () => {
    const { box } = setup();
    fireEvent.change(box, { target: { value: '1000000000' } });
    expect(box).toBeValid();
    fireEvent.change(box, { target: { value: '1000000001' } });
    expect(box).toBeInvalid();
    expect(box).toHaveAccessibleDescription(`token ${messages.errors.LIMIT_INVALID}`);
  });
});
