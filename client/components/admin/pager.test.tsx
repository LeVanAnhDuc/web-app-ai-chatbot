import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { Pager, pageSlots } from './pager';
import { renderAdmin } from './test-utils';

const t = messages.admin;

describe('pageSlots', () => {
  it('names every page up to 7', () => {
    expect(pageSlots(1, 1)).toEqual([1]);
    expect(pageSlots(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('collapses more than 7 around the current page', () => {
    expect(pageSlots(5, 12)).toEqual([1, null, 4, 5, 6, null, 12]);
  });

  it('hides no single page behind a gap near an end', () => {
    expect(pageSlots(1, 12)).toEqual([1, 2, 3, 4, 5, null, 12]);
    expect(pageSlots(4, 12)).toEqual([1, 2, 3, 4, 5, null, 12]);
    expect(pageSlots(9, 12)).toEqual([1, null, 8, 9, 10, 11, 12]);
    expect(pageSlots(12, 12)).toEqual([1, null, 8, 9, 10, 11, 12]);
  });
});

describe('Pager', () => {
  function setup(page: number, pages = 12) {
    const onPage = vi.fn();
    const onSize = vi.fn();
    const view = renderAdmin(() => (
      <Pager page={page} pages={pages} size={25} range="1–25" onPage={onPage} onSize={onSize} />
    ));
    return { ...view, onPage, onSize };
  }
  const button = (name: string) => screen.getByRole('button', { name });

  it('marks the current page and goes to the one pressed', async () => {
    const { user, onPage } = setup(5);
    expect(button('Trang 5')).toHaveAttribute('aria-current', 'page');
    expect(button('Trang 4')).not.toHaveAttribute('aria-current');
    await user.click(button('Trang 6'));
    await user.click(button(t.pagePrevious));
    await user.click(button(t.pageNext));
    expect(onPage.mock.calls).toEqual([[6], [4], [6]]);
    expect(screen.getByText('5 / 12')).toBeInTheDocument();
  });

  it('disables the arrow at each end, which keeps the focus', async () => {
    const { user, onPage, unmount } = setup(1);
    expect(button(t.pagePrevious)).toHaveAttribute('aria-disabled', 'true');
    expect(button(t.pageNext)).not.toHaveAttribute('aria-disabled');
    await user.click(button(t.pagePrevious));
    expect(button(t.pagePrevious)).toHaveFocus();
    expect(onPage).not.toHaveBeenCalled();
    unmount();
    setup(12);
    expect(button(t.pageNext)).toHaveAttribute('aria-disabled', 'true');
    expect(button(t.pagePrevious)).not.toHaveAttribute('aria-disabled');
  });

  it('offers 25, 50 and 100 rows', async () => {
    const { user, onSize } = setup(1);
    const size = screen.getByRole('combobox', { name: t.pageSizeLabel });
    expect(size).toHaveValue('25');
    expect([...size.querySelectorAll('option')].map((o) => o.value)).toEqual(['25', '50', '100']);
    await user.selectOptions(size, '100');
    expect(onSize).toHaveBeenCalledWith(100);
  });
});
