import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedContent } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import { SharedView } from './index';

const t = messages.share;
const PAGE = '<!doctype html><html><head><title>Lịch</title></head><body>1</body></html>';
const sharedAt = '2026-12-27T03:00:00.000Z';
const chat: SharedContent = {
  kind: 'chat',
  title: 'Kế hoạch',
  sharedAt,
  cut: true,
  edits: [
    {
      id: 'e1',
      messageId: 'a1',
      after: 'a1',
      key: 'html:lịch',
      code: PAGE.replace('>1<', '>2<'),
    },
  ],
  messages: [
    {
      id: 'u1',
      role: 'user',
      text: 'Làm lịch',
      hidden: 0,
      files: [
        { id: 'f1', name: 'anh.png', kind: 'image', size: 1 },
        { id: 'f2', name: 'so-lieu.xlsx', kind: 'file', size: 1 },
      ],
    },
    {
      id: 'a1',
      role: 'assistant',
      text: `Đây\n\n\`\`\`html\n${PAGE}\n\`\`\``,
      model: 'Gemini Flash',
      provider: 'gemini',
      unfinished: true,
    },
    { id: 'u2', role: 'user', text: 'Cảm ơn', files: [], hidden: 2 },
  ],
};

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        <SharedView token="abc" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  apiFetch.mockReset().mockResolvedValue(chat);
});

describe('SharedView', () => {
  it('shows a chat to read, with nothing to do in it', async () => {
    show();
    expect(await screen.findByRole('heading', { name: 'Kế hoạch' })).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/shared/abc');
    expect(screen.getByText('Làm lịch')).toBeInTheDocument();
    expect(screen.getByText(`Gemini Flash · ${t.unfinished}`)).toBeInTheDocument();
    expect(screen.getByText('2 file đính kèm không được chia sẻ')).toBeInTheDocument();
    expect(screen.getByText(t.cut)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'anh.png' })).toHaveAttribute(
      'src',
      expect.stringContaining('/shared/abc/files/f1'),
    );
    expect(screen.getByRole('button', { name: 'Tải so-lieu.xlsx' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: messages.chat.edit })).toBeNull();
  });

  it('opens a page of the chat without a way to change or share it', async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /Lịch/ }));
    expect(screen.getByTitle('Trang đang chạy: Lịch').getAttribute('srcdoc')).toContain('>2<');
    expect(
      screen.getByRole('option', { name: `Bản 2 · ${messages.chat.artifact.byOwner}` }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: messages.chat.artifact.code }));
    expect(screen.queryByRole('button', { name: messages.chat.artifact.edit })).toBeNull();
    expect(screen.queryByRole('button', { name: t.pageTitle })).toBeNull();
  });

  it('runs a shared page in the closed frame and says that it is not ours', async () => {
    apiFetch.mockResolvedValue({
      kind: 'page',
      title: 'Lịch',
      sharedAt,
      page: { kind: 'html', code: PAGE },
    });
    show();
    const frame = await screen.findByTitle('Trang đang chạy: Lịch');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms');
    expect(frame.getAttribute('srcdoc')).toContain("connect-src 'none'");
    expect(screen.getByText(t.pageNote)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.chat.artifact.close })).toBeNull();
  });

  it('says that a link is off', async () => {
    apiFetch.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND' }));
    show();
    expect(await screen.findByRole('heading', { name: t.goneTitle })).toBeInTheDocument();
  });
});
