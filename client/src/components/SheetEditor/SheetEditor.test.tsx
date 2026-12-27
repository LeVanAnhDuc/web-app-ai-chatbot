import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';
import { ExcelBook, createExcel, pack, unpack } from '@ai-chatbot/shared/office';
import type { EditorHandle } from '@/libs/officeEditor';
import messages from '@/locales/vi';
import SheetEditor from './index';

// jsdom has no layout.
Element.prototype.scrollTo = vi.fn();

it('keeps the line breaks of a cell, and writes new ones with Alt+Enter', async () => {
  const bytes = pack(createExcel([{ name: 'S', rows: [['a\nb'], ['c']] }]).save());
  const handle = createRef<EditorHandle>();
  const user = userEvent.setup({ delay: null });
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <SheetEditor blob={new Blob([new Uint8Array(bytes)])} onDirty={vi.fn()} handle={handle} />
    </NextIntlClientProvider>,
  );
  const cell = await screen.findByRole<HTMLTextAreaElement>('textbox');
  expect(cell).toHaveValue('a\nb');
  await user.click(cell);
  await user.keyboard('{F2}x{Enter}{F2}{Alt>}{Enter}{/Alt}d{Enter}');
  const book = new ExcelBook(unpack(handle.current!.save()!.bytes));
  expect([book.input('S', 0, 0), book.input('S', 1, 0)]).toEqual(['a\nbx', 'c\nd']);
});
