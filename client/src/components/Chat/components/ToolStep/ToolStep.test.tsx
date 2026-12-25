import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DynamicToolUIPart } from 'ai';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '@/locales/vi';
import { toolPart, waitingPart, writePart } from '@/test/chat';
import { ToolStep } from './index';

function setup(part: DynamicToolUIPart, streaming = false) {
  const { container } = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ToolStep part={part} streaming={streaming} />
    </NextIntlClientProvider>,
  );
  return { container, row: screen.getByRole('button'), user: userEvent.setup({ delay: null }) };
}

describe('ToolStep', () => {
  it('names the app and the tool, and nothing more once it is done', () => {
    const { row } = setup(toolPart());
    expect(row).toHaveTextContent(/^DeepWiki · Hỏi về repo$/);
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Đã gửi')).toBeNull();
  });

  it.each(['input-streaming', 'input-available'] as const)('says that it runs (%s)', (state) => {
    const { row } = setup(toolPart({ state, output: undefined }), true);
    expect(row).toHaveTextContent(/^DeepWiki · Hỏi về repo · đang chạy$/);
  });

  it('says that it failed, and never shows the text meant for the model', async () => {
    const { row, user, container } = setup(
      toolPart({ state: 'output-error', output: undefined, errorText: 'Stopped before it' }),
    );
    expect(row).toHaveTextContent(/^DeepWiki · Hỏi về repo · không chạy được$/);
    await user.click(row);
    expect(container).not.toHaveTextContent('Stopped');
    // It may never have been sent: the page does not know.
    expect(screen.getByRole('group', { name: 'Dữ liệu của lệnh gọi' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Kết quả' })).toHaveTextContent('Không có kết quả.');
    expect(container).not.toHaveTextContent(/Đã gửi|Đã nhận|Không gửi|Ứng dụng không trả về/);
  });

  it('counts as failed when the answer ended while it was running', () => {
    const { row } = setup(toolPart({ state: 'input-available', output: undefined }), false);
    expect(row).toHaveTextContent(/không chạy được$/);
  });

  const error = { state: 'output-error', output: undefined, errorText: 'raw' };
  it.each([
    ['bạn đã cho phép', writePart({}, { approved: true }), false],
    ['bạn đã từ chối', writePart(error, { outcome: 'denied' }), false],
    ['đang bị chặn', writePart(error, { outcome: 'blocked' }), false],
    ['Không rõ đã chạy xong chưa', writePart(error, { outcome: 'unknown', approved: true }), false],
    ['không chạy được', writePart(error, { approved: true }), false],
    ['không chạy được', writePart(error, { outcome: 'needs_auth' }), false],
    // Known before its error comes.
    ['đang bị chặn', waitingPart({}, { outcome: 'blocked' }), true],
    ['đang chờ bạn', waitingPart(), true],
    // Also when the answer is no longer the last one: nothing declined it yet.
    ['đang chờ bạn', waitingPart(), false],
    // Its answer ended without a word about it.
    ['Không rõ đã chạy xong chưa', waitingPart({}, { outcome: undefined }), false],
  ])('says "%s"', async (words, part, streaming) => {
    const { container, row, user } = setup(part, streaming);
    expect(row).toHaveTextContent(new RegExp(`^Notion · Tạo trang · ${words}$`));
    await user.click(row);
    expect(container).not.toHaveTextContent('raw');
  });

  it('does not claim that the app answered nothing when the call never reached it', async () => {
    const { row, user, container } = setup(writePart(error, { outcome: 'denied' }));
    await user.click(row);
    expect(container).toHaveTextContent('Không gửi tới ứng dụng');
    expect(container).toHaveTextContent('title: Kế hoạch');
    expect(container).not.toHaveTextContent('Đã gửi');
  });

  it('opens to what was sent and received, and closes again', async () => {
    const { row, user } = setup(
      toolPart({ input: { repoName: 'vercel/ai', options: { deep: true }, limit: 3 } }),
    );
    await user.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const sent = screen.getByRole('group', { name: 'Đã gửi' });
    expect(sent).toHaveAttribute('tabindex', '0');
    expect(sent.className).toContain('max-h-60');
    expect(screen.getByText('repoName: vercel/ai')).toBeInTheDocument();
    expect(screen.getByText('options: {"deep":true}')).toBeInTheDocument();
    expect(screen.getByText('limit: 3')).toBeInTheDocument();
    // A long result scrolls inside, also by keyboard.
    const received = screen.getByRole('group', { name: 'Đã nhận' });
    expect(received).toHaveTextContent('Câu trả lời của repo');
    expect(received).toHaveAttribute('tabindex', '0');
    await user.click(row);
    expect(screen.queryByText('Đã gửi')).toBeNull();
  });

  it('keeps markdown and HTML as plain text', async () => {
    const { container, row, user } = setup(
      toolPart({ input: { q: '**a** <img src=x>' }, output: '# Tiêu đề\n<b>đậm</b>' }),
    );
    await user.click(row);
    expect(container).toHaveTextContent('q: **a** <img src=x>');
    expect(container).toHaveTextContent('# Tiêu đề <b>đậm</b>');
    expect(container.querySelector('img, h1, h2, b')).toBeNull();
  });

  it.each([
    ['chỉ **chữ**', 'chỉ **chữ**'],
    [['a', 1], '["a",1]'],
  ])('shows an input that has no names as one line (%j)', async (input, line) => {
    const { row, user } = setup(toolPart({ input }));
    await user.click(row);
    expect(screen.getByRole('group', { name: 'Đã gửi' })).toHaveTextContent(line);
  });

  it.each([{}, [], '', null])('says so when nothing was sent (%j)', async (input) => {
    const { row, user } = setup(toolPart({ input }));
    await user.click(row);
    expect(screen.getByRole('group', { name: 'Đã gửi' })).toHaveTextContent('Không có dữ liệu');
  });

  it('still says something without the names or the input', async () => {
    const { row, user } = setup(
      toolPart({
        state: 'input-streaming',
        toolMetadata: undefined,
        input: undefined,
        output: undefined,
      }),
      true,
    );
    expect(row).toHaveTextContent(/^Ứng dụng · đang chạy$/);
    await user.click(row);
    expect(screen.getByText('Không có dữ liệu')).toBeInTheDocument();
    expect(screen.queryByText('Đã nhận')).toBeNull();
  });
});
