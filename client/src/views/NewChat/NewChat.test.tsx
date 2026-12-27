import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { replace, router } = vi.hoisted(() => {
  const replace = vi.fn();
  // Next's router object is referentially stable, so the mock must be too.
  return { replace, router: { replace } };
});
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/useModels', () => ({
  useModels: () => ({
    models: [],
    voice: { listen: false, speak: false },
    status: 'ready',
    retry: vi.fn(),
  }),
  useSelectedModel: () => [null, vi.fn()],
}));

import { startNewChat } from '@/hooks/useNewChat';
import { NewChat } from './index';

function setup() {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <NewChat />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const box = () => screen.getByRole('textbox', { name: messages.chat.composerLabel });

beforeEach(() => {
  replace.mockReset();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('NewChat', () => {
  it('starts a fresh chat whenever a new-chat entry point bumps the nonce', async () => {
    setup();
    const user = userEvent.setup({ delay: null });
    await user.type(box(), 'dở dang');
    expect(box()).toHaveValue('dở dang');

    act(() => startNewChat());

    expect(box()).toHaveValue('');
  });

  it('hands over to /c/<id> when mounted under that URL (back/forward onto a rewritten entry)', () => {
    window.history.replaceState(null, '', '/c/22222222-2222-4222-8222-222222222222');
    setup();
    expect(replace).toHaveBeenCalledWith('/c/22222222-2222-4222-8222-222222222222');
  });

  it('hands over to /c/<id> on popstate while already mounted (Back onto a rewritten entry)', async () => {
    setup();
    expect(replace).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/c/x');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/c/x'));
  });

  it('does not hand over for a hash-only change (a footnote link) under a /c/<id> URL', async () => {
    setup();
    window.history.replaceState(null, '', '/c/x');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/c/x'));
    replace.mockReset();

    window.history.replaceState(null, '', '/c/x#fn1');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await new Promise((r) => setTimeout(r, 20));
    expect(replace).not.toHaveBeenCalled();
  });

  it('hands over when Back lands on /c/x#fn1 from a different path (same hash is not enough to skip)', async () => {
    setup();
    window.history.replaceState(null, '', '/settings');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await new Promise((r) => setTimeout(r, 20));
    replace.mockReset();

    window.history.replaceState(null, '', '/c/x#fn1');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/c/x'));
  });

  it('ignores popstate while the URL is /', async () => {
    setup();
    window.dispatchEvent(new PopStateEvent('popstate'));
    await new Promise((r) => setTimeout(r, 20));
    expect(replace).not.toHaveBeenCalled();
  });

  it('does not redirect on a plain / mount, nor when the nonce is bumped under /c/<id>', () => {
    setup();
    expect(replace).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/c/22222222-2222-4222-8222-222222222222');
    act(() => startNewChat());
    expect(replace).not.toHaveBeenCalled();
  });
});
