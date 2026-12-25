import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  useSearchParams: () => new URLSearchParams(params.value),
}));

import { AdminView } from './index';
import { renderAdmin } from '@/test/admin';

const t = messages.admin;
beforeEach(() => {
  params.value = '';
  window.history.pushState(null, '', '/admin');
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string) =>
    path === '/admin/providers'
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

const selected = (name: string) =>
  expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');

describe('AdminView', () => {
  it('starts on the providers without asking for the limits; nor the accounts', async () => {
    renderAdmin(() => <AdminView />);
    selected(t.tabProviders);
    expect(await screen.findByText(t.noProviders)).toBeInTheDocument();
    expect(apiFetch.mock.calls).toEqual([['/admin/providers']]);
  });

  it('opens ?tab=limits, and falls back to the providers on an unknown tab', async () => {
    params.value = 'tab=limits';
    const { unmount } = renderAdmin(() => <AdminView />);
    selected(t.tabLimits);
    expect(await screen.findByRole('textbox', { name: 'Flash' })).toBeInTheDocument();
    unmount();
    params.value = 'tab=nope';
    renderAdmin(() => <AdminView />);
    selected(t.tabProviders);
  });

  it('puts the tab in the URL and keeps unsaved limits across tabs', async () => {
    params.value = 'tab=limits';
    const { user, update } = renderAdmin(() => <AdminView />);
    await user.type(await screen.findByRole('textbox', { name: 'Flash' }), '12');
    await user.click(screen.getByRole('tab', { name: t.tabProviders }));
    expect(window.location.search).toBe('');
    params.value = '';
    update();
    expect(screen.queryByRole('textbox', { name: 'Flash' })).toBeNull();
    await user.click(screen.getByRole('tab', { name: t.tabLimits }));
    expect(window.location.search).toBe('?tab=limits');
    params.value = 'tab=limits';
    update();
    expect(screen.getByRole('textbox', { name: 'Flash' })).toHaveValue('12');
  });

  it('opens ?tab=users, and asks for no accounts while another tab is shown', async () => {
    params.value = 'tab=users';
    const { user, update } = renderAdmin(() => <AdminView />);
    selected(t.tabUsers);
    expect(await screen.findByRole('searchbox', { name: t.searchUsers })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: t.tabLimits }));
    params.value = 'tab=limits';
    update();
    expect(await screen.findByRole('textbox', { name: 'Flash' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
    const asked = apiFetch.mock.calls.filter(([path]) => path.startsWith('/admin/users'));
    expect(asked).toHaveLength(1);
  });
});
