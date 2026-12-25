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
