import { render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { refreshOnce, replace, refresh, nav } = vi.hoisted(() => ({
  refreshOnce: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  nav: { pathname: '/', search: '' },
}));

vi.mock('@/lib/api', () => ({ refreshOnce }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

import { SessionGate } from './session-gate';

function setup() {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <SessionGate />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  refreshOnce.mockReset();
  replace.mockReset();
  refresh.mockReset();
  nav.pathname = '/';
  nav.search = '';
});

describe('SessionGate', () => {
  it('renders a labelled spinner', () => {
    refreshOnce.mockReturnValue(new Promise(() => {}));
    setup();
    expect(screen.getByRole('status', { name: messages.app.sessionChecking })).toBeInTheDocument();
  });

  it('refreshes the route when the session was refreshed', async () => {
    refreshOnce.mockResolvedValue(true);
    setup();
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(replace).not.toHaveBeenCalled();
  });

  it('sends the visitor to /login with the current path as next when refresh fails', async () => {
    nav.pathname = '/c/abc';
    nav.search = 'x=1';
    refreshOnce.mockResolvedValue(false);
    setup();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login?next=%2Fc%2Fabc%3Fx%3D1'));
    expect(refresh).not.toHaveBeenCalled();
  });
});
