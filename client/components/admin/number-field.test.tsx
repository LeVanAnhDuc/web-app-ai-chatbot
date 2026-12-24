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
  const page = (
    <NextIntlClientProvider locale="vi" messages={messages}>
      <Host />
    </NextIntlClientProvider>
  );
  render(page);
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

  it('keeps leading zeros while editing, so the first digit can be replaced', async () => {
    const { box, onChange, user } = setup(50_000);
    await typeAt(user, box, 1, '{Backspace}'); // 5|0.000
    expect(box).toHaveValue('0.000');
    expect(onChange).toHaveBeenLastCalledWith(0);
    await user.keyboard('6');
    expect(box).toHaveValue('60.000');
    expect(onChange).toHaveBeenLastCalledWith(60_000);
    await typeAt(user, box, 0, '{Delete}'); // |60.000
    expect(box).toHaveValue('0.000');
    await user.keyboard('7');
    expect(box).toHaveValue('70.000');
  });

  it('strips the leading zeros on blur', async () => {
    const { box, onChange, user } = setup(50_000);
    await typeAt(user, box, 1, '{Backspace}');
    await user.tab();
    expect(box).toHaveValue('0');
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('takes pasted grouped numbers, with spaces around them', async () => {
    const { box, user } = setup();
    for (const [pasted, shown] of [
      [' 2500\n', '2.500'],
      ['1.000.000', '1.000.000'],
      ['50,000', '50.000'],
    ]) {
      await user.clear(box);
      await user.paste(pasted);
      expect(box).toHaveValue(shown);
    }
  });

  it('refuses a paste that would turn into another number', async () => {
    const { box, onChange, user } = setup(7);
    for (const pasted of [
      '1.5',
      '1,5',
      '1.00',
      '0.500',
      '0,500',
      '05.000',
      '1.000,000',
      '1 000',
      '.500',
      '  ',
    ]) {
      await user.tripleClick(box);
      await user.paste(pasted);
      expect(box).toHaveValue('7');
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it('gives dropped text the same check as pasted text', () => {
    const { box } = setup();
    const drop = (text: string) => fireEvent.drop(box, { dataTransfer: { getData: () => text } });
    expect(drop('1.5')).toBe(false);
    expect(drop('0.500')).toBe(false);
    expect(drop('1.500')).toBe(true);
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

describe('NumberField, changed from outside', () => {
  it('drops what was being edited for the new number', async () => {
    const page = (value: number) => (
      <NextIntlClientProvider locale="vi" messages={messages}>
        <NumberField id="n" aria-label="Trần" value={value} onChange={() => {}} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(page(0));
    const box = screen.getByRole('textbox', { name: 'Trần' });
    fireEvent.change(box, { target: { value: '0000' } });
    expect(box).toHaveValue('0.000');
    rerender(page(1500));
    expect(box).toHaveValue('1.500');
    // Back to the number the old text stood for: the old text does not return.
    rerender(page(0));
    expect(box).toHaveValue('0');
  });
});
