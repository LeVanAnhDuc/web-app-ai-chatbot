import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DynamicToolUIPart } from 'ai';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { waitingPart } from '@/test/chat';
import { ApprovalBox } from './index';

function setup(
  call: DynamicToolUIPart,
  props: Partial<React.ComponentProps<typeof ApprovalBox>> = {},
) {
  const onChoose = vi.fn();
  const { container } = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ApprovalBox call={call} several={false} onChoose={onChoose} {...props} />
    </NextIntlClientProvider>,
  );
  return { container, onChoose, user: userEvent.setup({ delay: null }) };
}
const button = (name: string) => screen.getByRole('button', { name });

describe('ApprovalBox', () => {
  it('says what the app wants, with each argument by name', () => {
    setup(waitingPart());
    expect(screen.getByRole('group', { name: 'Notion muốn tạo trang' })).toBeInTheDocument();
    expect(screen.getAllByRole('term').map((el) => el.textContent)).toEqual(['title', 'parent']);
    expect(screen.getAllByRole('definition').map((el) => el.textContent)).toEqual([
      'Kế hoạch',
      'Công việc',
    ]);
  });

  it('keeps the names in a label as they are written', () => {
    setup(waitingPart({}, { label: 'Tìm trong Google Drive' }));
    expect(
      screen.getByRole('group', { name: 'Notion muốn tìm trong Google Drive' }),
    ).toBeInTheDocument();
  });

  it('names the tool of an app added by its address as it is, and marks the app', () => {
    const info = { pluginId: '1a2b3c4d-0000-4000-8000-000000000000', plugin: 'Notion' };
    // The end of a long name is cut for the model.
    const call = { toolName: 'x1a2b3c4d__Delete_ever_0f0f0f0f' };
    setup(waitingPart(call, { ...info, label: 'Delete.everything' }));
    const box = screen.getByRole('group', { name: 'Notion muốn chạy Delete.everything' });
    expect(box).toHaveTextContent('Tự thêm');
  });

  it('does not mark an app of the marketplace', () => {
    const pluginId = '1a2b3c4d-0000-4000-8000-000000000000';
    const { container } = setup(waitingPart({ toolName: 'notion__create' }, { pluginId }));
    expect(container).not.toHaveTextContent('Tự thêm');
  });

  it('reports the choice, is reached by keyboard and takes no focus itself', async () => {
    const { onChoose, user } = setup(waitingPart());
    expect(document.body).toHaveFocus();
    await user.click(button('Từ chối'));
    await user.tab();
    expect(button('Cho phép')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onChoose.mock.calls).toEqual([[false], [true]]);
    // The box it belongs to is read out with the button.
    expect(button('Cho phép')).toHaveAccessibleDescription('Notion muốn tạo trang');
    expect(button('Cho phép').className).toContain('min-h-11');
  });

  it('cuts a long value and opens to the exact data', async () => {
    const input = { content: `${'a'.repeat(400)}HẾT`, options: { deep: true } };
    const { container, user } = setup(waitingPart({ input }));
    expect(container).not.toHaveTextContent('HẾT');
    expect(screen.getAllByRole('definition')[0].textContent).toMatch(/^a{300}…$/);
    const more = button('Xem toàn bộ dữ liệu sẽ gửi');
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const all = screen.getByRole('group', { name: 'Toàn bộ dữ liệu sẽ gửi' });
    expect(JSON.parse(all.textContent!)).toEqual(input);
    expect(all).toHaveAttribute('tabindex', '0');
    await user.click(more);
    expect(container).not.toHaveTextContent('HẾT');
  });

  it('shows markdown and HTML as plain text', () => {
    const { container } = setup(waitingPart({ input: { q: '**a** <img src=x> [b](http://c)' } }));
    expect(container).toHaveTextContent('**a** <img src=x> [b](http://c)');
    expect(container.querySelector('img, a, b, strong')).toBeNull();
  });

  it.each([
    ['\u202e', '\\u202E'],
    ['\u2066', '\\u2066'],
    ['\u200b', '\\u200B'],
    ['\u200f', '\\u200F'],
    ['\ufeff', '\\uFEFF'],
    ['\u0007', '\\u0007'],
    ['\u007f', '\\u007F'],
    ['\u009b', '\\u009B'],
    ['\r', '\\u000D'],
    ['\u2028', '\\u2028'],
    ['\u2029', '\\u2029'],
    ['\u00ad', '\\u00AD'],
    ['\u034f', '\\u034F'],
    ['\u2060', '\\u2060'],
    ['\u3164', '\\u3164'],
    ['\ufe0f', '\\uFE0F'],
    ['\u200d', '\\u200D'],
    // Tags: a whole text can hide in them. Above U+FFFF JSON wants a pair.
    ['\u{e0041}', '\\uDB40\\uDC41'],
    ['\u{e0100}', '\\uDB40\\uDD00'],
  ])('writes out a character that cannot be seen (%j)', async (hidden, shown) => {
    const { container, user } = setup(
      waitingPart({ input: { [`na${hidden}me`]: `a${hidden}b`, deep: { x: `c${hidden}d` } } }),
    );
    expect(screen.getAllByRole('term')[0].textContent).toBe(`na${shown}me`);
    expect(screen.getAllByRole('definition')[0].textContent).toBe(`a${shown}b`);
    await user.click(button('Xem toàn bộ dữ liệu sẽ gửi'));
    expect(container.textContent).not.toContain(hidden);
    const all = screen.getByRole('group', { name: 'Toàn bộ dữ liệu sẽ gửi' }).textContent!;
    // Still the exact data: JSON may write any character like this.
    expect(JSON.parse(all)).toEqual({
      [`na${hidden}me`]: `a${hidden}b`,
      deep: { x: `c${hidden}d` },
    });
  });

  it.each([
    ['❤\ufe0f\ufe0f', '❤\ufe0f\\uFE0F'],
    ['1\ufe0f2', '1\\uFE0F2'],
    ['🎉\u200d', '🎉\\u200D'],
    ['🎉\u200da', '🎉\\u200Da'],
    ['a\u200d🎉', 'a\\u200D🎉'],
    ['🎉\u200d\u200d🎉', '🎉\\u200D\\u200D🎉'],
  ])('writes out what is no part of an emoji (%j)', (value, shown) => {
    setup(waitingPart({ input: { a: value } }));
    expect(screen.getByRole('definition').textContent).toBe(shown);
  });

  it('leaves Vietnamese, line breaks, tabs and emoji as they are', async () => {
    const text =
      'Đặng Thuỳ Trâm\n\tkế hoạch 🎉 ❤\ufe0f 👩\u200d💻 👩🏽\u200d💻 ❤\ufe0f\u200d🔥 1\ufe0f\u20e3';
    const { user } = setup(
      waitingPart({ input: { a: text.normalize('NFC'), b: text.normalize('NFD') } }),
    );
    expect(screen.getAllByRole('definition').map((el) => el.textContent)).toEqual([
      text.normalize('NFC'),
      text.normalize('NFD'),
    ]);
    await user.click(button('Xem toàn bộ dữ liệu sẽ gửi'));
    const all = screen.getByRole('group', { name: 'Toàn bộ dữ liệu sẽ gửi' }).textContent!;
    expect(all).toContain('Đặng Thuỳ Trâm'.normalize('NFD'));
    expect(all).not.toContain('\\u');
  });

  it('says so when nothing is sent, and still speaks without the names', () => {
    setup(waitingPart({ input: {}, toolMetadata: { outcome: 'waiting' } }));
    expect(screen.getByRole('group', { name: 'Ứng dụng muốn i-notion__create' })).toHaveTextContent(
      'Không có dữ liệu',
    );
  });

  it('one of several shows its choice in words too', () => {
    setup(waitingPart(), { several: true, choice: true });
    expect(button('Cho phép')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Từ chối')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Đã chọn cho phép. Chờ bạn chọn nốt.')).toBeInTheDocument();
  });
});
