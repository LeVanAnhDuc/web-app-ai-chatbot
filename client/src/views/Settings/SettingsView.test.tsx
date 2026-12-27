import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import type { Skill } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch, push, params } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  params: { value: '' },
}));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/settings',
  useSearchParams: () => new URLSearchParams(params.value),
}));

import { ApiError } from '@/libs/api';
import { ConsoleShell } from '@/layouts/ConsoleShell';
import { SettingsView } from './index';

const t = messages.settings;
const SKILLS: Skill[] = [
  { id: 's1', name: 'dich', description: 'Dịch Anh Việt', instructions: 'Dịch' },
  { id: 's2', name: 'review', description: 'Review code', instructions: 'Review' },
];

let saved: string;
let skills: Skill[];
let onWrite: (path: string, init: RequestInit) => unknown;

beforeEach(() => {
  saved = 'Trả lời ngắn.';
  skills = SKILLS;
  onWrite = (_path, init) => JSON.parse(String(init.body ?? '{}'));
  params.value = '';
  push.mockReset();
  window.history.pushState(null, '', '/before');
  window.history.pushState(null, '', '/settings');
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method) return onWrite(path, init);
    return path === '/skills' ? { skills } : { instructions: saved };
  });
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  // Let the guard's last history move finish, so it cannot reach into the next test.
  await new Promise((r) => setTimeout(r, 30));
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => (
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>
        <ConsoleShell area="settings" user={{ id: '1', email: 'a@b.co', role: 'user' }}>
          <SettingsView />
        </ConsoleShell>
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
  const view = render(page());
  return { ...view, update: () => view.rerender(page()), user: userEvent.setup({ delay: null }) };
}

const box = () => screen.findByRole('textbox', { name: t.instructionsLabel });
const saveButton = () => screen.getByRole('button', { name: t.saveInstructions });
const writes = () => apiFetch.mock.calls.filter(([, init]) => init?.method);

describe('SettingsView tabs', () => {
  it('starts on the instructions; ?tab=skills opens the skills', async () => {
    const { unmount } = setup();
    expect(screen.getByRole('link', { name: t.tabInstructions })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await box();
    unmount();
    params.value = 'tab=skills';
    setup();
    expect(screen.getByRole('link', { name: t.tabSkills })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText('/dich')).toBeInTheDocument();
  });

  it('puts the chosen tab in the URL', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('link', { name: t.tabSkills }));
    expect(window.location.search).toBe('?tab=skills');
  });
});

describe('the usage tab', () => {
  it('is opened by ?tab=usage and put in the URL when chosen', async () => {
    const { user, unmount } = setup();
    await user.click(screen.getByRole('link', { name: messages.usage.title }));
    expect(window.location.search).toBe('?tab=usage');
    unmount();
    params.value = 'tab=usage';
    apiFetch.mockRejectedValue(new ApiError(0, null));
    setup();
    expect(screen.getByRole('link', { name: messages.usage.title })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await screen.findByText(messages.usage.loadTodayFailed)).toBeInTheDocument();
  });
});

describe('instructions', () => {
  it('shows what is saved with its counter; nothing to save yet', async () => {
    saved = 'x'.repeat(142);
    setup();
    expect(await box()).toHaveValue(saved);
    expect(screen.getByText('142 / 2.000')).toBeInTheDocument();
    expect(screen.getByText(t.instructionsHint)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('saves a change and says so', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user } = setup();
    await user.type(await box(), ' Có code.');
    await user.click(saveButton());
    expect(writes()).toEqual([
      [
        '/settings/instructions',
        { method: 'PUT', body: JSON.stringify({ instructions: 'Trả lời ngắn. Có code.' }) },
      ],
    ]);
    await waitFor(() => expect(success).toHaveBeenCalledWith(t.saved));
    expect(await box()).toHaveValue('Trả lời ngắn. Có code.');
    expect(saveButton()).toBeDisabled();
  });

  it('can be emptied, and blank changes are no changes', async () => {
    const { user } = setup();
    await user.type(await box(), '  ');
    expect(saveButton()).toBeDisabled();
    await user.clear(await box());
    expect(saveButton()).toBeEnabled();
  });

  it('cannot save a text that is too long, counted in code points', async () => {
    setup();
    fireEvent.change(await box(), { target: { value: '😀'.repeat(2000) } });
    expect(screen.getByText('2.000 / 2.000')).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
    fireEvent.change(await box(), { target: { value: '😀'.repeat(2001) } });
    expect(saveButton()).toBeDisabled();
    expect(await box()).toBeInvalid();
    expect(screen.getByText(messages.errors.TEXT_TOO_LONG)).toBeInTheDocument();
  });

  it('keeps the text when saving fails, and can retry', async () => {
    const error = vi.spyOn(toast, 'error');
    onWrite = () => {
      throw new ApiError(0, null);
    };
    const { user } = setup();
    await user.type(await box(), ' Thêm.');
    await user.click(saveButton());
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(await box()).toHaveValue('Trả lời ngắn. Thêm.');
    expect(saveButton()).toBeEnabled();
  });

  it('offers a retry when it cannot be loaded, and never an empty box to save over it', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, null));
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: t.retry }));
    expect(await box()).toHaveValue('Trả lời ngắn.');
  });
});

describe('leaving with unsaved instructions', () => {
  const dialog = () => screen.queryByRole('alertdialog');
  // Outside React, like any link of the shell as far as the form is concerned.
  let anchor: HTMLAnchorElement;
  beforeEach(() => {
    anchor = document.createElement('a');
    anchor.href = '/c/a';
    anchor.textContent = 'Cuộc chat A';
    document.body.append(anchor);
  });
  afterEach(() => anchor.remove());
  const link = () => anchor;
  /** Whether the click on the link went through to the page's own handlers. */
  function watchLink() {
    const clicked = vi.fn((e: Event) => e.preventDefault());
    link().addEventListener('click', clicked);
    return clicked;
  }

  it('does not ask when nothing changed', async () => {
    const { user } = setup();
    await box();
    const clicked = watchLink();
    await user.click(link());
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it('asks on a link: staying keeps the text, leaving follows the link', async () => {
    const { user } = setup();
    await user.type(await box(), ' Mới');
    const clicked = watchLink();
    await user.click(link());
    expect(dialog()).toBeInTheDocument();
    expect(clicked).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: t.stay }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(await box()).toHaveValue('Trả lời ngắn. Mới');

    await user.click(link());
    await user.click(screen.getByRole('button', { name: t.leave }));
    await waitFor(() => expect(clicked).toHaveBeenCalledTimes(1));
  });

  it('leaves a click that opens a new tab alone', async () => {
    const { user } = setup();
    await user.type(await box(), ' Mới');
    const clicked = watchLink();
    fireEvent.click(link(), { ctrlKey: true });
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it('asks on the back button', async () => {
    const { user } = setup();
    await user.type(await box(), ' Mới');
    act(() => window.history.back());
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/settings');
    await user.click(screen.getByRole('button', { name: t.stay }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(await box()).toHaveValue('Trả lời ngắn. Mới');

    act(() => window.history.back());
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.leave }));
    await waitFor(() => expect(window.location.pathname).toBe('/before'));
  });

  it('one press on back is enough once the text was saved', async () => {
    const { user } = setup();
    await user.type(await box(), ' Mới');
    await user.click(saveButton());
    await waitFor(() => expect(saveButton()).toBeDisabled());
    // The extra entry is taken off by itself, which is not instant.
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    act(() => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe('/before'));
    expect(dialog()).toBeNull();
  });

  it('asks when the tab is closed, only while something is unsaved', async () => {
    const { user } = setup();
    await box();
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(true);
    await user.type(await box(), ' Mới');
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(false);
  });

  it('switching to the skills and back keeps the text without asking', async () => {
    const { user, update } = setup();
    await user.type(await box(), ' Mới');
    params.value = 'tab=skills';
    update();
    expect(screen.queryByRole('textbox', { name: t.instructionsLabel })).toBeNull();
    params.value = '';
    update();
    expect(await box()).toHaveValue('Trả lời ngắn. Mới');
    expect(dialog()).toBeNull();
  });
});

describe('skills', () => {
  beforeEach(() => {
    params.value = 'tab=skills';
  });

  it('lists the skills with their actions', async () => {
    setup();
    expect(await screen.findByText('/dich')).toBeInTheDocument();
    expect(screen.getByText('Dịch Anh Việt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sửa /review' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xoá /review' })).toBeInTheDocument();
  });

  it('says so when there is none, and when loading fails', async () => {
    skills = [];
    const { unmount } = setup();
    expect(await screen.findByText(t.noSkills)).toBeInTheDocument();
    unmount();
    skills = SKILLS;
    apiFetch.mockImplementationOnce(async () => ({ instructions: '' }));
    apiFetch.mockRejectedValueOnce(new ApiError(0, null));
    const { user } = setup();
    expect(await screen.findByText(messages.skills.loadFailed)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.retry }));
    expect(await screen.findByText('/dich')).toBeInTheDocument();
  });

  it('creates a skill and gives the focus back to the button', async () => {
    const created: Skill = { id: 's3', name: 'email', description: 'd', instructions: 'i' };
    onWrite = () => ({ skill: created });
    const { user } = setup();
    await screen.findByText('/dich');
    const create = screen.getByRole('button', { name: messages.skills.create });
    await user.click(create);
    const form = within(await screen.findByRole('dialog'));
    await user.type(form.getByRole('textbox', { name: messages.skills.nameLabel }), 'email');
    await user.type(form.getByRole('textbox', { name: messages.skills.descriptionLabel }), 'd');
    await user.type(form.getByRole('textbox', { name: messages.skills.instructionsLabel }), 'i');
    await user.click(form.getByRole('button', { name: messages.skills.create }));
    expect(await screen.findByText('/email')).toBeInTheDocument();
    await waitFor(() => expect(create).toHaveFocus());
  });

  it('edits a skill', async () => {
    onWrite = () => ({ skill: { ...SKILLS[0], name: 'dich-anh' } });
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Sửa /dich' }));
    const form = within(await screen.findByRole('dialog'));
    expect(form.getByRole('textbox', { name: messages.skills.nameLabel })).toHaveValue('dich');
    await user.click(form.getByRole('button', { name: messages.skills.save }));
    expect(await screen.findByText('/dich-anh')).toBeInTheDocument();
    expect(writes()[0][0]).toBe('/skills/s1');
  });

  it('asks before deleting', async () => {
    onWrite = () => undefined;
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Xoá /dich' }));
    const ask = within(await screen.findByRole('alertdialog'));
    expect(ask.getByText(/\/dich/)).toBeInTheDocument();
    await user.click(ask.getByRole('button', { name: messages.skills.cancel }));
    expect(writes()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Xoá /dich' }));
    await user.click(screen.getByRole('button', { name: t.deleteSkill }));
    await waitFor(() => expect(screen.queryByText('/dich')).toBeNull());
    expect(writes()).toEqual([['/skills/s1', { method: 'DELETE' }]]);
    expect(screen.getByText('/review')).toBeInTheDocument();
  });

  it('keeps the dialog open and says why when deleting fails', async () => {
    const error = vi.spyOn(toast, 'error');
    onWrite = () => {
      throw new ApiError(0, null);
    };
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Xoá /dich' }));
    await user.click(await screen.findByRole('button', { name: t.deleteSkill }));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});
