import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));

import { ApiError } from '@/lib/api';
import { history, model, renderIntl } from './test-utils';
import { UsageView } from './usage-view';

const t = messages.usage;
const serve = async (path: string) =>
  path === '/usage/today' ? { resetsAt: '2099-01-01T00:00:00.000Z', models: [model()] } : history();

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(serve);
});

describe('UsageView', () => {
  it('shows today with the reset time, and the last 30 days', async () => {
    renderIntl(<UsageView />);
    expect(await screen.findByRole('meter')).toBeInTheDocument();
    expect(screen.getByText('Làm mới lúc 07:00')).toBeInTheDocument();
    expect(await screen.findByRole('slider')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t.today })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t.history })).toBeInTheDocument();
  });

  it('offers a retry for what could not be loaded', async () => {
    apiFetch.mockRejectedValue(new ApiError(0, null));
    renderIntl(<UsageView />);
    expect(await screen.findByText(t.loadTodayFailed)).toBeInTheDocument();
    expect(await screen.findByText(t.loadHistoryFailed)).toBeInTheDocument();
    apiFetch.mockImplementation(serve);
    const user = userEvent.setup();
    for (const retry of screen.getAllByRole('button', {
      name: messages.settings.retry,
    })) {
      await user.click(retry);
    }
    expect(await screen.findByRole('meter')).toBeInTheDocument();
    expect(await screen.findByRole('slider')).toBeInTheDocument();
  });
});
