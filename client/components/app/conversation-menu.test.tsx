import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { ConversationMenu } from './conversation-menu';

function setup() {
  const onRename = vi.fn();
  const onDelete = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ConversationMenu onRename={onRename} onDelete={onDelete} />
    </NextIntlClientProvider>,
  );
  return { onRename, onDelete, user: userEvent.setup({ delay: null }) };
}

const trigger = () => screen.getByRole('button', { name: 'Tuỳ chọn cuộc chat' });

describe('ConversationMenu', () => {
  it('opens with exactly two menu items and a separator between them', async () => {
    const { user } = setup();
    await user.click(trigger());
    const menu = await screen.findByRole('menu');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Đổi tên', 'Xoá cuộc chat']);
    expect(within(menu).getByRole('separator')).toBeInTheDocument();
    // Items are 44px.
    for (const item of items) expect(item).toHaveClass('min-h-11');
  });

  it('colours the delete item red on both its icon and its text; rename stays neutral', async () => {
    const { user } = setup();
    await user.click(trigger());
    const [rename, del] = screen.getAllByRole('menuitem');
    expect(del).toHaveClass('text-destructive');
    expect(del.querySelector('svg')).toHaveClass('text-destructive');
    expect(rename).not.toHaveClass('text-destructive');
    expect(rename.querySelector('svg')).not.toHaveClass('text-destructive');
  });

  it('calls onRename / onDelete from the items', async () => {
    const { user, onRename, onDelete } = setup();
    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'Đổi tên' }));
    expect(onRename).toHaveBeenCalledTimes(1);
    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'Xoá cuộc chat' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('opens below the trigger, start-aligned, and Esc returns focus to the trigger', async () => {
    const { user } = setup();
    await user.click(trigger());
    const menu = await screen.findByRole('menu');
    expect(menu).toHaveAttribute('data-side', 'bottom');
    expect(menu).toHaveAttribute('data-align', 'start');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('keeps the trigger visible when the row is the open one', () => {
    render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <ConversationMenu onRename={vi.fn()} onDelete={vi.fn()} active />
      </NextIntlClientProvider>,
    );
    expect(trigger()).toHaveClass('opacity-100');
  });
});
