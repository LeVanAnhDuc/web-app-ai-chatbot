import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Columns2Icon, LayoutGridIcon } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { DropdownMenuSwitchItem } from '@/components/ui/dropdown-menu';
import messages from '@/locales/vi';
import { ComposerMenu } from './index';

function setup() {
  const onSwitch = vi.fn();
  const onPicked = vi.fn();
  const onSelect = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ComposerMenu
        items={[
          { id: 'compare', icon: Columns2Icon, label: 'So sánh', hint: 'h', onSelect },
          {
            id: 'apps',
            icon: LayoutGridIcon,
            label: 'Ứng dụng',
            hint: '1 đang bật',
            page: {
              title: 'Trong cuộc chat này',
              content: (
                <DropdownMenuSwitchItem checked onCheckedChange={onSwitch}>
                  DeepWiki
                </DropdownMenuSwitchItem>
              ),
            },
          },
        ]}
        onPicked={onPicked}
      />
    </NextIntlClientProvider>,
  );
  const add = screen.getByRole('button', { name: messages.chat.add });
  add.focus();
  return { add, onSwitch, onPicked, onSelect, user: userEvent.setup({ delay: null }) };
}
const first = () => screen.findByRole('menuitem', { name: /^Ứng dụng/ });
const back = () => screen.findByRole('menuitem', { name: /Trong cuộc chat này$/ });

/** Radix moves the focus a moment after the arrow key. */
async function arrow(user: ReturnType<typeof userEvent.setup>, key: string, to: () => HTMLElement) {
  await user.keyboard(`{${key}}`);
  await waitFor(() => expect(to()).toHaveFocus());
}
const appsNow = () => screen.getByRole('menuitem', { name: /^Ứng dụng/ });
const switchNow = () => screen.getByRole('menuitemcheckbox', { name: 'DeepWiki' });

describe('ComposerMenu', () => {
  it('opens a second step in the same menu and returns, by keyboard', async () => {
    const { user, onSwitch } = setup();
    await user.keyboard('{Enter}');
    await first();
    await arrow(user, 'ArrowDown', appsNow);
    await user.keyboard('{Enter}');
    expect(await back()).toHaveFocus();
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(screen.queryByRole('menuitem', { name: /So sánh/ })).toBeNull();

    // A switch does not close the menu.
    await arrow(user, 'ArrowDown', switchNow);
    await user.keyboard('{Enter}');
    expect(onSwitch).toHaveBeenCalledWith(false);
    expect(switchNow()).toHaveFocus();

    const title = await back();
    await arrow(user, 'ArrowUp', () => title);
    await user.keyboard('{Enter}');
    expect(await first()).toHaveFocus();
  });

  it('closes with Escape from the second step, and starts over the next time', async () => {
    const { add, user, onPicked } = setup();
    await user.keyboard('{Enter}');
    await first();
    await arrow(user, 'ArrowDown', appsNow);
    await user.keyboard('{Enter}');
    await back();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(add).toHaveFocus();
    expect(onPicked).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(await first()).toBeInTheDocument();
  });
});
