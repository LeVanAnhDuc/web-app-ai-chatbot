import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { Skill } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));

import { Composer } from './composer';

const make = (name: string): Skill => ({
  id: `id-${name}`,
  name,
  description: `Mô tả ${name}`,
  instructions: 'x',
});
const ALL = ['dich', 'email', 'review', 'tomtat'].map(make);

let skills: Skill[];
beforeEach(() => {
  skills = ALL;
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_path: string, init?: RequestInit) =>
    init?.method === 'POST' ? { skill: make('moi') } : { skills },
  );
});

type User = ReturnType<typeof userEvent.setup>;

function setup() {
  const onSend = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>
        <Composer
          onSend={onSend}
          onStop={vi.fn()}
          streaming={false}
          disabled={false}
          belowSlot={null}
          menuItems={[]}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  // The role turns into combobox while the menu is open, so find the element once.
  const box = screen.getByLabelText<HTMLTextAreaElement>(messages.chat.composerLabel);
  return { onSend, box, user: userEvent.setup({ delay: null }) };
}

const options = () => screen.queryAllByRole('option').map((o) => o.textContent);
const active = () => screen.getByRole('option', { selected: true });
const chip = (name: string) => screen.queryByRole('button', { name: `Bỏ skill /${name}` });
const sendButton = () => screen.queryByRole('button', { name: messages.chat.send });

async function open(user: User, box: HTMLElement, text = '/') {
  await user.type(box, text);
  await screen.findAllByRole('option', { name: /dich|review|email/ });
}

describe('Composer slash menu', () => {
  it('asks for the skills only when the menu opens', async () => {
    const { box, user } = setup();
    await user.type(box, 'a/');
    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.clear(box);
    await open(user, box);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it('lists every skill plus "create", and is wired as a combobox', async () => {
    const { box, user } = setup();
    await open(user, box);
    expect(options()).toHaveLength(5);
    expect(options()[0]).toContain('/dich');
    expect(options()[0]).toContain('Mô tả dich');
    expect(options()[4]).toBe(messages.skills.createNew);
    expect(box).toHaveAttribute('role', 'combobox');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(box).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
    expect(box).toHaveAttribute('aria-activedescendant', active().id);
  });

  it('filters while typing; a space or no match closes it', async () => {
    const { box, user } = setup();
    await open(user, box, '/re');
    expect(options()[0]).toContain('/review');
    expect(options()).toHaveLength(2);
    await user.type(box, 'x');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box).not.toHaveAttribute('role');
    await user.type(box, '{Backspace}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.type(box, ' ');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('moves with the arrows, wrapping, and picks with Enter without sending', async () => {
    const { box, user, onSend } = setup();
    await open(user, box);
    await user.keyboard('{ArrowDown}');
    expect(active()).toHaveTextContent('/email');
    expect(box).toHaveAttribute('aria-activedescendant', active().id);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(active()).toHaveTextContent(messages.skills.createNew);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(chip('dich')).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('picks with Tab and with a click, keeping the focus in the box', async () => {
    const { box, user } = setup();
    await open(user, box, '/re');
    await user.keyboard('{Tab}');
    expect(chip('review')).toBeInTheDocument();
    expect(box).toHaveFocus();
    await open(user, box);
    await user.click(screen.getByRole('option', { name: /\/email/ }));
    // One skill per message: the new one replaces the old.
    expect(chip('email')).toBeInTheDocument();
    expect(chip('review')).toBeNull();
    expect(box).toHaveFocus();
  });

  it('Escape closes it and keeps the text, which can then be sent as typed', async () => {
    const { box, user, onSend } = setup();
    await open(user, box, '/dich');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box).toHaveValue('/dich');
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith('/dich', null);
  });

  it('ignores Enter, Tab and arrows that belong to an input method', async () => {
    const { box, user, onSend } = setup();
    await open(user, box);
    fireEvent.keyDown(box, { key: 'ArrowDown', isComposing: true });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    expect(active()).toHaveTextContent('/dich');
    expect(chip('dich')).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
    expect(chip('dich')).toBeInTheDocument();
  });

  it('sends a pasted path as plain text', async () => {
    const { box, user, onSend } = setup();
    await user.click(box);
    await user.paste('/usr/bin/node chạy lỗi');
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith('/usr/bin/node chạy lỗi', null);
  });

  it('spends the chip with its message', async () => {
    const { box, user, onSend } = setup();
    await open(user, box, '/di');
    await user.keyboard('{Enter}hello world{Enter}');
    expect(onSend).toHaveBeenCalledWith('hello world', { id: 'id-dich', name: 'dich' });
    expect(chip('dich')).toBeNull();
    expect(box).toHaveValue('');
  });

  it('does not send a half-typed command while the skills are still loading', async () => {
    let answer!: (value: unknown) => void;
    apiFetch.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { box, user, onSend } = setup();
    await user.type(box, '/dich{Enter}');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByText(messages.skills.loading)).toBeInTheDocument();
    answer({ skills });
    expect(await screen.findByRole('option', { name: /\/dich/ })).toBeInTheDocument();
  });

  it('offers a retry when the skills cannot be loaded', async () => {
    apiFetch.mockRejectedValueOnce(new Error('down'));
    const { box, user } = setup();
    await user.type(box, '/');
    await user.click(await screen.findByRole('option', { name: messages.skills.retry }));
    expect(await screen.findByRole('option', { name: /\/dich/ })).toBeInTheDocument();
  });

  it('shows only "create" when there is no skill yet', async () => {
    skills = [];
    const { box, user } = setup();
    await user.type(box, '/');
    await screen.findByRole('option', { name: messages.skills.createNew });
    expect(options()).toEqual([messages.skills.createNew]);
  });

  it('creates a skill from the menu and uses it right away', async () => {
    const { box, user } = setup();
    await open(user, box);
    await user.click(screen.getByRole('option', { name: messages.skills.createNew }));
    const dialog = await screen.findByRole('dialog');
    const field = (name: string) => within(dialog).getByRole('textbox', { name });
    await user.type(field(messages.skills.nameLabel), 'moi');
    await user.type(field(messages.skills.descriptionLabel), 'd');
    await user.type(field(messages.skills.instructionsLabel), 'i');
    await user.click(within(dialog).getByRole('button', { name: messages.skills.create }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(chip('moi')).toBeInTheDocument();
    expect(box).toHaveValue('');
    await waitFor(() => expect(box).toHaveFocus());
  });
});

describe('Composer slash in front of a text', () => {
  /** Types at the very start of the box, in front of what is there. */
  const typeAtStart = (user: User, box: HTMLElement, text: string) =>
    user.type(box, text, { initialSelectionStart: 0, initialSelectionEnd: 0 });

  it('opens the menu; picking removes only the slash', async () => {
    const { box, user, onSend } = setup();
    await user.type(box, 'xin chao');
    await typeAtStart(user, box, '/');
    expect(await screen.findByRole('option', { name: /\/dich/ })).toBeInTheDocument();
    expect(options()).toHaveLength(5);
    await user.keyboard('{Enter}');
    expect(box).toHaveValue('xin chao');
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith('xin chao', { id: 'id-dich', name: 'dich' });
  });

  it('filters by what is typed after the slash, and removes that too', async () => {
    const { box, user } = setup();
    await user.type(box, 'xin chao');
    await typeAtStart(user, box, '/re');
    await screen.findByRole('option', { name: /\/review/ });
    expect(options()).toHaveLength(2);
    await user.keyboard('{Backspace}');
    expect(options()).toHaveLength(2);
    await user.keyboard('{Backspace}');
    expect(options()).toHaveLength(5);
    await user.keyboard('em{Enter}');
    expect(chip('email')).toBeInTheDocument();
    expect(box).toHaveValue('xin chao');
  });

  it('Escape keeps slash and text', async () => {
    const { box, user } = setup();
    await user.type(box, 'xin chao');
    await typeAtStart(user, box, '/');
    await screen.findByRole('option', { name: /\/dich/ });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box).toHaveValue('/xin chao');
  });

  it('stays closed when a path that is already there is edited', async () => {
    const { box, user } = setup();
    await user.click(box);
    await user.paste('/usr/bin/node chạy lỗi');
    await user.type(box, 'd', { initialSelectionStart: 1, initialSelectionEnd: 1 });
    expect(box).toHaveValue('/dusr/bin/node chạy lỗi');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('Composer skill chip', () => {
  async function withChip() {
    const s = setup();
    await open(s.user, s.box);
    await s.user.keyboard('{Enter}');
    return s;
  }

  // jsdom has no layout, so this pins the classes that make it.
  it('is on its own line above the text below 640px, beside it from there', async () => {
    const { box } = await withChip();
    const button = chip('dich')!;
    expect(button.nextElementSibling).toBe(box);
    expect(box.parentElement).toHaveClass('flex-col', 'sm:flex-row');
    expect(button).toHaveClass('max-w-full', 'sm:max-w-[45%]');
    expect(box).toHaveClass('w-full', 'sm:w-auto', 'sm:flex-1');
  });

  it('needs text too: no send button and no Enter with the chip alone', async () => {
    const { box, user, onSend } = await withChip();
    expect(sendButton()).toBeNull();
    await user.keyboard('{Enter}');
    expect(onSend).not.toHaveBeenCalled();
    await user.type(box, 'chào');
    expect(sendButton()).toBeEnabled();
  });

  it('Backspace removes it only at the very start of the box', async () => {
    const { box, user } = await withChip();
    await user.type(box, 'ab');
    await user.keyboard('{Backspace}');
    expect(chip('dich')).toBeInTheDocument();
    // A selection starting at 0 deletes text, not the chip.
    box.setSelectionRange(0, 1);
    await user.keyboard('{Backspace}');
    expect(box).toHaveValue('');
    expect(chip('dich')).toBeInTheDocument();
    await user.keyboard('{Backspace}');
    expect(chip('dich')).toBeNull();
  });

  it('can be removed by pressing it (touch keyboards may not report Backspace)', async () => {
    const { box, user } = await withChip();
    await user.click(chip('dich')!);
    expect(chip('dich')).toBeNull();
    expect(box).toHaveFocus();
  });
});

describe('Composer "Dùng skill"', () => {
  async function useSkillItem(user: User) {
    await user.click(screen.getByRole('button', { name: messages.chat.add }));
    await user.click(await screen.findByRole('menuitem', { name: /Dùng skill/ }));
    await screen.findByRole('option', { name: /\/dich/ });
  }

  it('opens the menu over a draft and keeps the draft', async () => {
    const { box, user } = setup();
    await user.type(box, 'dở dang');
    await useSkillItem(user);
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).toHaveValue('dở dang');
    expect(options()).toHaveLength(5);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(chip('email')).toBeInTheDocument();
    expect(box).toHaveValue('dở dang');
  });

  it('opens over a text that starts with a slash but is no skill, and keeps it', async () => {
    const { box, user } = setup();
    await user.type(box, '/home');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await useSkillItem(user);
    expect(options()).toHaveLength(5);
    await waitFor(() => expect(box).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(chip('dich')).toBeInTheDocument();
    expect(box).toHaveValue('/home');
  });

  it('creating a skill from there keeps the text as well', async () => {
    const { box, user } = setup();
    await user.type(box, '/home');
    await useSkillItem(user);
    await user.click(screen.getByRole('option', { name: messages.skills.createNew }));
    const dialog = within(await screen.findByRole('dialog'));
    const field = (name: string) => dialog.getByRole('textbox', { name });
    await user.type(field(messages.skills.nameLabel), 'moi');
    await user.type(field(messages.skills.descriptionLabel), 'd');
    await user.type(field(messages.skills.instructionsLabel), 'i');
    await user.click(dialog.getByRole('button', { name: messages.skills.create }));
    expect(await screen.findByRole('button', { name: 'Bỏ skill /moi' })).toBeInTheDocument();
    expect(box).toHaveValue('/home');
  });

  it('with an empty box starts a command, so typing filters', async () => {
    const { box, user } = setup();
    await useSkillItem(user);
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).toHaveValue('/');
    await user.keyboard('re');
    expect(options()).toHaveLength(2);
    await user.keyboard('{Enter}');
    expect(chip('review')).toBeInTheDocument();
    expect(box).toHaveValue('');
  });
});
