import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdminUserDetail } from '@ai-chatbot/shared';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { history, model } from '@/test/usage';
import messages from '@/locales/vi';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ApiError } from '@/libs/api';
import { renderAdmin } from '@/test/admin';
import { UserView } from './index';

const t = messages.admin;
const detail = (): AdminUserDetail => ({
  user: {
    id: 'u1',
    email: 'binh@example.com',
    role: 'user',
    createdAt: '2026-12-01T20:00:00.000Z',
  },
  today: {
    resetsAt: '2026-12-25T00:00:00.000Z',
    models: [
      model({ modelId: 'g', label: 'Flash', used: 8200, limit: 50_000 }),
      model({ modelId: 'o', label: 'Nemotron', provider: 'openrouter', used: 0, limit: 80_000 }),
    ],
  },
  limits: [
    { modelId: 'g', label: 'Flash', provider: 'gemini', dailyTokens: null, defaultTokens: 50_000 },
    {
      modelId: 'o',
      label: 'Nemotron',
      provider: 'openrouter',
      dailyTokens: 80_000,
      defaultTokens: null,
    },
  ],
  history: history(),
});

let account: AdminUserDetail;
let onWrite: () => unknown;
beforeEach(() => {
  account = detail();
  onWrite = () => undefined;
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_path: string, init?: RequestInit) =>
    init?.method ? onWrite() : account,
  );
});
afterEach(async () => {
  vi.restoreAllMocks();
  // Let the leave guard's last history move finish, so it cannot reach into the next test.
  await new Promise((r) => setTimeout(r, 30));
});

const setup = (me = 'admin', id = 'u1') =>
  renderAdmin(() => <UserView id={id} currentUserId={me} />);
const box = (name: string) => screen.findByRole('textbox', { name });
const save = () => screen.getByRole('button', { name: t.saveLimits });
const drop = () => screen.queryByRole('button', { name: 'Bỏ trần riêng của Nemotron' });
const writes = () =>
  apiFetch.mock.calls
    .filter(([, init]) => init?.method)
    .map(([path, init]) => [init.method, path, JSON.parse(init.body)]);

describe('UserView', () => {
  it('shows who it is, the usage of today and of 30 days', async () => {
    setup();
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('binh@example.com');
    // The day in the browser's time zone.
    expect(screen.getByText('Tham gia 02/12/2026')).toBeInTheDocument();
    expect(screen.getAllByText(t.roleUser)).toHaveLength(2); // the way back, and the role
    expect(screen.getByRole('meter', { name: 'Flash' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: messages.usage.chartLabel })).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/admin/users/u1');
  });

  it('does not say "you" about an account that used nothing', async () => {
    account.history = history(true);
    setup();
    expect(await screen.findByText(t.accountNoUsage)).toBeInTheDocument();
  });

  it('shows own limits beside the defaults and marks them in words', async () => {
    setup();
    expect(await box('Flash')).toHaveValue('');
    expect(await box('Flash')).toHaveAccessibleDescription(/Mặc định 50\.000 token/);
    expect(await box('Nemotron')).toHaveValue('80.000');
    expect(await box('Nemotron')).toHaveAccessibleDescription(/Mặc định không giới hạn/);
    const bars = screen.getAllByRole('meter').map((m) => m.closest('li')!);
    expect(within(bars[0]).queryByText(t.ownLimit)).toBeNull();
    expect(within(bars[1]).getByText(t.ownLimit)).toBeInTheDocument();
  });

  it('"Bỏ" empties the box, and saving sends null for that model only', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user } = setup();
    await box('Nemotron');
    await user.click(drop()!);
    expect(await box('Nemotron')).toHaveValue('');
    expect(await box('Nemotron')).toHaveFocus();
    expect(drop()).toBeNull();
    expect(writes()).toEqual([]);
    onWrite = () => {
      account = detail();
      account.limits[1].dailyTokens = null;
      account.today.models[1].limit = null;
    };
    await user.click(save());
    expect(writes()).toEqual([
      ['PUT', '/admin/users/u1/limits', { limits: [{ modelId: 'o', dailyTokens: null }] }],
    ]);
    await waitFor(() => expect(success).toHaveBeenCalledWith(t.limitsSaved));
    // The bars come from the server again.
    await waitFor(() => expect(screen.queryByText(t.ownLimit)).toBeNull());
    expect(save()).toBeDisabled();
  });

  it('keeps an unsaved number through a refetch, and after a failed save', async () => {
    const error = vi.spyOn(toast, 'error');
    const { user, qc } = setup();
    await user.type(await box('Flash'), '7');
    account = detail();
    account.limits[1].dailyTokens = 90_000;
    await act(() => qc.invalidateQueries());
    await waitFor(async () => expect(await box('Nemotron')).toHaveValue('90.000'));
    expect(await box('Flash')).toHaveValue('7');
    onWrite = () => {
      throw new ApiError(0, null);
    };
    await user.click(save());
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(await box('Flash')).toHaveValue('7');
    expect(save()).toBeEnabled();
  });

  it('shows the saved number even when reading it again fails', async () => {
    const { user } = setup();
    await user.type(await box('Flash'), '7');
    onWrite = () => {
      apiFetch.mockRejectedValue(new ApiError(500, null));
    };
    await user.click(save());
    await waitFor(() => expect(save()).toBeDisabled());
    expect(await box('Flash')).toHaveValue('7');
  });

  it('moves the bars with the saved limits, without waiting for the refetch', async () => {
    const { user } = setup();
    await user.type(await box('Flash'), '9000');
    await user.click(drop()!);
    onWrite = () => {
      apiFetch.mockImplementation(() => new Promise(() => {}));
    };
    await user.click(save());
    // 8.200 used of the new 9.000; Nemotron is back on its default, no limit.
    expect(await screen.findByText('Còn 800 token')).toBeInTheDocument();
    expect(screen.getByText(messages.usage.unlimited)).toBeInTheDocument();
    expect(screen.getAllByText(t.ownLimit)).toHaveLength(1);
  });

  it('shows the not-found page for an unknown id', async () => {
    apiFetch.mockRejectedValue(new ApiError(404, null));
    setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: t.accountGoneTitle }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.accountGoneAction })).toHaveAttribute(
      'href',
      '/admin?tab=users',
    );
  });

  it('offers a retry for any other failure', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user } = setup();
    expect(await screen.findByText(t.accountLoadFailed)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('binh@example.com');
  });
});

describe('the role of an account', () => {
  const grant = () => screen.findByRole('button', { name: t.grantAdmin });
  async function ask() {
    const view = setup();
    await view.user.click(await grant());
    const dialog = await screen.findByRole('alertdialog');
    return { ...view, dialog, confirm: within(dialog).getByRole('button', { name: t.grantAdmin }) };
  }

  it('cannot be changed on the own account', async () => {
    setup('u1');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: t.grantAdmin })).toBeNull();
  });

  it('takes an id in capitals for the same account', async () => {
    const { unmount } = setup('u1', 'U1');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: t.grantAdmin })).toBeNull();
    unmount();
    const { user } = setup('admin', 'U1');
    await user.click(await grant());
    onWrite = () => {
      apiFetch.mockImplementation(() => new Promise(() => {}));
    };
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: t.grantAdmin }));
    expect(await screen.findByText(t.roleAdmin)).toBeInTheDocument();
  });

  it('asks first, naming the account and what changes', async () => {
    const { user, dialog } = await ask();
    expect(dialog).toHaveAccessibleName(t.grantTitle);
    expect(dialog).toHaveAccessibleDescription(/binh@example\.com .*mọi tài khoản/);
    await user.click(within(dialog).getByRole('button', { name: t.cancel }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(writes()).toEqual([]);
    const button = await grant();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('gives the role, and then offers to take it away', async () => {
    const { user, confirm } = await ask();
    onWrite = () => {
      account = detail();
      account.user.role = 'admin';
    };
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(writes()).toEqual([['PUT', '/admin/users/u1/role', { role: 'admin' }]]);
    expect(screen.getByText(t.roleAdmin)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.revokeAdmin }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveAccessibleName(t.revokeTitle);
    await user.click(within(dialog).getByRole('button', { name: t.revokeAdmin }));
    await waitFor(() =>
      expect(writes()[1]).toEqual(['PUT', '/admin/users/u1/role', { role: 'user' }]),
    );
  });

  it('sends once however often it is confirmed', async () => {
    let done = () => {};
    onWrite = () => new Promise<void>((resolve) => (done = resolve));
    const { confirm } = await ask();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(writes()).toHaveLength(1);
    await act(async () => done());
  });

  it('stays open and says why when the server refuses', async () => {
    onWrite = () => {
      throw new ApiError(409, { code: 'OWN_ROLE' } as never);
    };
    const { user, dialog, confirm } = await ask();
    await user.click(confirm);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(messages.errors.OWN_ROLE);
    expect(confirm).toBeEnabled();
  });

  it('says plainly that the account or the role is gone', async () => {
    const { user, dialog, confirm } = await ask();
    apiFetch.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND' } as never));
    await user.click(confirm);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t.accountGoneBody);
    await user.click(within(dialog).getByRole('button', { name: t.cancel }));
    expect(
      await screen.findByRole('heading', { level: 1, name: t.accountGoneTitle }),
    ).toBeInTheDocument();
  });
});
