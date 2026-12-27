import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '@/locales/vi';
import { SheetGrid } from './index';

const t = messages.files;

function setup(bytes: Uint8Array) {
  // jsdom's Blob does not hand its bytes out everywhere.
  const blob = { arrayBuffer: async () => new Uint8Array(bytes).buffer } as unknown as Blob;
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <SheetGrid blob={blob} />
    </NextIntlClientProvider>,
  );
}

describe('SheetGrid', () => {
  it('shows a real workbook sheet by sheet', async () => {
    setup(
      new Uint8Array(
        readFileSync(path.resolve(process.cwd(), '../shared/src/office/fixtures/sales.xlsx')),
      ),
    );
    const total = await screen.findByRole('cell', { name: '937,537.50' });
    expect(total).toHaveAttribute('title', '937,537.50\n=SUM(E3:E12)');
    expect(screen.getByRole('columnheader', { name: 'E' })).toBeVisible();
    expect(screen.getByText(t.sheetDrawings)).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'An (ẩn)' }));
    expect(screen.getByRole('cell', { name: 'bi mat' })).toBeVisible();
    expect(screen.queryByText(t.sheetDrawings)).toBeNull();
    expect(screen.getByRole('button', { name: 'An (ẩn)' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says when a file cannot be opened', async () => {
    setup(new Uint8Array([1, 2, 3]));
    expect(await screen.findByText(t.openFailed)).toBeVisible();
  });
});
