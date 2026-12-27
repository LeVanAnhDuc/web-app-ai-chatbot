import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttachmentInfo, FileVersion } from '@ai-chatbot/shared';
import { createExcel, ExcelBook, pack, unpack } from '@ai-chatbot/shared/office';
import messages from '@/locales/vi';

const api = vi.hoisted(() => ({
  getFileContent: vi.fn(),
  getFileText: vi.fn(),
  getFileVersions: vi.fn(),
  saveFileVersion: vi.fn(),
}));
vi.mock('@/requests/attachments', () => api);
const saveBlob = vi.hoisted(() => vi.fn());
vi.mock('@/libs/saveBlob', () => ({ saveBlob }));

import { ApiError } from '@/libs/api';
import { FileViewer } from './index';

const t = messages.files;
const file: AttachmentInfo = {
  id: 'f1',
  name: 'so.xlsx',
  kind: 'file',
  size: 1,
  format: 'xlsx',
};
const versionOf = (id: string, version: number, author: FileVersion['author']): FileVersion => ({
  id,
  version,
  author,
  size: 1,
  createdAt: '2026-12-27T03:00:00.000Z',
});
let items: FileVersion[];

function setup(version?: number) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        <FileViewer file={file} version={version}>
          <button type="button">mở</button>
        </FileViewer>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const versions = () => screen.findByRole('combobox', { name: t.versions });

async function edit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByText('mở'));
  await user.click(await screen.findByRole('button', { name: t.edit.start }));
  const input = await screen.findByRole('textbox', {}, { timeout: 5000 });
  await user.clear(input);
  await user.type(input, 'mới{Enter}');
}

beforeEach(() => {
  vi.clearAllMocks();
  // Not in jsdom.
  Element.prototype.scrollTo = vi.fn();
  items = [versionOf('f1', 1, 'user'), versionOf('f2', 2, 'ai')];
  const bytes = pack(createExcel([{ name: 'A', rows: [['cũ']] }]).save());
  api.getFileContent.mockImplementation(() => Promise.resolve(new Blob([new Uint8Array(bytes)])));
  api.getFileVersions.mockImplementation(() =>
    Promise.resolve({ name: file.name, format: 'xlsx', items }),
  );
  api.saveFileVersion.mockImplementation(() => {
    const made = versionOf('f3', 3, 'user');
    items = [...items, made];
    return Promise.resolve(made);
  });
});

describe('FileViewer with a file that has versions', () => {
  it('begins with the newest version, or the one asked for', async () => {
    const user = setup();
    await user.click(screen.getByText('mở'));
    expect(await versions()).toHaveValue('f2');
    expect(screen.getByRole('button', { name: t.edit.start })).toBeInTheDocument();
  });

  it('makes an old version the newest again instead of editing it', async () => {
    const user = setup(1);
    await user.click(screen.getByText('mở'));
    expect(await versions()).toHaveValue('f1');
    expect(screen.queryByRole('button', { name: t.edit.start })).not.toBeInTheDocument();
    const again = screen.getByRole('button', { name: t.useAgain });
    await waitFor(() => expect(again).toBeEnabled());
    await user.click(again);
    await waitFor(async () => expect(await versions()).toHaveValue('f3'));
    expect(api.saveFileVersion).toHaveBeenCalledWith('f2', expect.any(Blob));
  });

  it('saves what was typed as a new version, made from the one that was opened', async () => {
    const user = setup();
    await edit(user);
    await user.click(screen.getByRole('button', { name: t.edit.save }));
    await waitFor(async () => expect(await versions()).toHaveValue('f3'));
    const [base, saved] = api.saveFileVersion.mock.calls[0] as [string, Blob];
    expect(base).toBe('f2');
    const book = new ExcelBook(unpack(new Uint8Array(await saved.arrayBuffer())));
    expect(book.input('A', 0, 0)).toBe('mới');
  });

  it('asks before unsaved changes are lost', async () => {
    const user = setup();
    await edit(user);
    await user.click(screen.getByRole('button', { name: t.close }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: t.edit.stay }),
    );
    expect(screen.getByRole('button', { name: t.edit.save })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.close }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: t.edit.leave }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.saveFileVersion).not.toHaveBeenCalled();
  });

  it('keeps the work when somebody else saved first, and lets it be downloaded', async () => {
    const user = setup();
    await edit(user);
    api.saveFileVersion.mockImplementationOnce(() => {
      items = [...items, versionOf('f9', 3, 'ai')];
      return Promise.reject(new ApiError(409, { statusCode: 409, code: 'FILE_CHANGED' } as never));
    });
    await user.click(screen.getByRole('button', { name: t.edit.save }));
    const alert = await screen.findByRole('alert');
    await user.click(within(alert).getByRole('button', { name: t.edit.conflictDownload }));
    expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'so.xlsx');
    await user.click(within(alert).getByRole('button', { name: t.edit.conflictOpen }));
    expect(await versions()).toHaveValue('f9');
  });
});
