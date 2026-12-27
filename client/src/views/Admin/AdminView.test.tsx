import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminStats } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const { apiFetch, params } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  params: { value: '' },
}));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(params.value),
}));

import { ConsoleShell } from '@/layouts/ConsoleShell';
import { AdminView } from './index';
import { renderAdmin } from '@/test/admin';

const t = messages.admin;
const days = Array.from({ length: 30 }, (_, i) => ({
  day: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
  models: [] as { modelId: string; tokens: number; turns: number }[],
}));
const empty: AdminStats = {
  history: { days, models: [] },
  activeUsers: days.map(() => 0),
  users: { total: 3, joined: 1 },
  files: { count: 0, bytes: 0 },
  topUsers: [],
};
let stats: AdminStats;
beforeEach(() => {
  stats = empty;
  params.value = '';
  window.history.pushState(null, '', '/admin');
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string) =>
    path === '/admin/stats'
      ? stats
      : path === '/admin/providers'
        ? { providers: [] }
        : path.startsWith('/admin/users')
          ? { items: [], total: 0 }
          : {
              limits: [
                {
                  modelId: 'g',
                  label: 'Flash',
                  provider: 'gemini',
                  dailyTokens: null,
                },
              ],
              customAccounts: 0,
            },
  );
});

const page = () => (
  <ConsoleShell area="admin" user={{ id: '1', email: 'a@b.co', role: 'admin' }}>
    <AdminView />
  </ConsoleShell>
);
const selected = (name: string) => {
  expect(screen.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument();
};

describe('AdminView', () => {
  it('starts on the overview without asking for the limits; nor the accounts', async () => {
    renderAdmin(page);
    selected(t.tabOverview);
    expect(await screen.findAllByText(t.noUsageYet)).not.toHaveLength(0);
    expect(apiFetch.mock.calls).toEqual([['/admin/stats']]);
  });

  it('opens ?tab=limits, and falls back to the overview on an unknown tab', async () => {
    params.value = 'tab=limits';
    const { unmount } = renderAdmin(page);
    selected(t.tabLimits);
    expect(await screen.findByRole('textbox', { name: 'Flash' })).toBeInTheDocument();
    unmount();
    params.value = 'tab=nope';
    renderAdmin(page);
    selected(t.tabOverview);
  });

  it('puts the tab in the URL and keeps unsaved limits across tabs', async () => {
    params.value = 'tab=limits';
    const { user, update } = renderAdmin(page);
    await user.type(await screen.findByRole('textbox', { name: 'Flash' }), '12');
    await user.click(screen.getByRole('link', { name: t.tabOverview }));
    expect(window.location.search).toBe('');
    params.value = '';
    update();
    expect(screen.queryByRole('textbox', { name: 'Flash' })).toBeNull();
    await user.click(screen.getByRole('link', { name: t.tabLimits }));
    expect(window.location.search).toBe('?tab=limits');
    params.value = 'tab=limits';
    update();
    expect(screen.getByRole('textbox', { name: 'Flash' })).toHaveValue('12');
  });

  it('opens ?tab=users, and asks for no accounts while another tab is shown', async () => {
    params.value = 'tab=users';
    const { user, update } = renderAdmin(page);
    selected(t.tabUsers);
    expect(await screen.findByRole('searchbox', { name: t.searchUsers })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: t.tabLimits }));
    params.value = 'tab=limits';
    update();
    expect(await screen.findByRole('textbox', { name: 'Flash' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
    const asked = apiFetch.mock.calls.filter(([path]) => path.startsWith('/admin/users'));
    expect(asked).toHaveLength(1);
  });

  it('shows the numbers of the whole app and who uses it most', async () => {
    const models = [{ modelId: 'g', tokens: 1200, turns: 4 }];
    stats = {
      ...empty,
      history: {
        days: days.map((d, i) => (i === 29 ? { ...d, models } : d)),
        models: [{ modelId: 'g', label: 'Flash', provider: 'gemini' }],
      },
      activeUsers: days.map((_, i) => (i === 29 ? 2 : 0)),
      files: { count: 7, bytes: 2 * 1024 * 1024 },
      topUsers: [{ id: 'u1', email: 'lan@example.com', tokens: 900, turns: 3 }],
    };
    renderAdmin(page);
    const top = await screen.findByRole('region', { name: t.topUsers });
    expect(within(top).getByRole('link', { name: 'lan@example.com' })).toHaveAttribute(
      'href',
      '/admin/users/u1',
    );
    expect(within(top).getByRole('listitem')).toHaveTextContent('900 · 3 lượt');
    expect(screen.getByRole('region', { name: t.byModel })).toHaveTextContent(
      'Flash1.200 · 4 lượt',
    );
    expect(screen.getByText('2 MB')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: t.activeByDay })).toHaveTextContent(
      '30/11: 2 người có hỏi AI',
    );
  });

  it('links back to the chat', () => {
    renderAdmin(page);
    const [back] = screen.getAllByRole('link', { name: messages.app.backToChat });
    expect(back).toHaveAttribute('href', '/');
  });
});
