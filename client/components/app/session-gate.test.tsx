import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { refreshOnce, replace, refresh, router, nav } = vi.hoisted(() => {
  const replace = vi.fn();
  const refresh = vi.fn();
  return {
    refreshOnce: vi.fn(),
    replace,
    refresh,
    router: { replace, refresh },
    nav: { pathname: '/', search: '' },
  };
});

vi.mock('@/lib/api', () => ({ refreshOnce }));
vi.mock('next/navigation', () => ({
  // Stable identity, like the real router: the gate's effect depends on it.
  useRouter: () => router,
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

  it('stops spinning when the server still sees no session after a refresh', async () => {
    vi.useFakeTimers();
    try {
      nav.pathname = '/c/abc';
      refreshOnce.mockResolvedValue(true);
      setup();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
      expect(screen.getByRole('alert')).toHaveTextContent(messages.app.sessionFailed);
      expect(screen.getByRole('link', { name: messages.app.sessionRelogin })).toHaveAttribute(
        'href',
        '/login?next=%2Fc%2Fabc',
      );
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: messages.app.sessionRetry }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(refreshOnce).toHaveBeenCalledTimes(2);
      expect(refresh).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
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
