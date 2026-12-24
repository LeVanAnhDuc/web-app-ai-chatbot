import { screen, waitFor, within } from '@testing-library/react';
import type { ProviderId, ProviderQuota, QuotaMetric } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));

import { ApiError } from '@/lib/api';
import { ProviderCards } from './provider-cards';
import { renderAdmin } from './test-utils';

const t = messages.admin;
// 14:02 and 07:00 in Asia/Ho_Chi_Minh, the time zone of the tests.
const metric = (over: Partial<QuotaMetric>): QuotaMetric => ({
  kind: 'requests',
  window: 'day',
  used: 0,
  limit: null,
  source: 'counted',
  observedAt: '2026-12-24T07:02:00.000Z',
  resetsAt: '2026-12-25T00:00:00.000Z',
  editable: false,
  ...over,
});
const openrouter: ProviderQuota = {
  provider: 'openrouter',
  status: 'ok',
  metrics: [metric({ used: 23, limit: 50, source: 'provider' })],
};
const gemini: ProviderQuota = {
  provider: 'gemini',
  status: 'ok',
  metrics: [
    metric({
      modelId: 'g',
      modelLabel: 'Flash',
      used: 310,
      limit: 1000,
      editable: true,
    }),
    metric({
      modelId: 'g',
      modelLabel: 'Flash',
      kind: 'tokens',
      used: 1_240_000,
      editable: true,
    }),
  ],
};

let providers: ProviderQuota[];
beforeEach(() => {
  providers = [openrouter, gemini];
  apiFetch.mockReset();
  apiFetch.mockImplementation(async () => ({ providers }));
});

const setup = () => renderAdmin(() => <ProviderCards />);
const card = async (name: string) => within(await screen.findByRole('region', { name }));

describe('ProviderCards', () => {
  it('shows one card for each provider the API returns, and no other', async () => {
    setup();
    await card('OpenRouter');
    expect(
      screen.getAllByRole('region').map((r) => within(r).getByRole('heading').textContent),
    ).toEqual(['OpenRouter', 'Gemini']);
    expect(screen.queryByText('Groq')).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith('/admin/providers');
  });

  it('shows the numbers, the source and the times of each metric', async () => {
    setup();
    const or = await card('OpenRouter');
    expect(or.getByText('Request mỗi ngày')).toBeInTheDocument();
    expect(or.getByText('23')).toBeInTheDocument();
    expect(or.getByText('Còn 27')).toBeInTheDocument();
    expect(or.getByText('Nhà cung cấp báo · 14:02')).toBeInTheDocument();
    expect(or.getByText('Làm mới lúc 07:00')).toBeInTheDocument();
    expect(or.queryByRole('button')).toBeNull();

    const g = await card('Gemini');
    expect(g.getByText('Server tự đếm · trần nhập tay · 14:02')).toBeInTheDocument();
    expect(g.getByText('Server tự đếm · 14:02')).toBeInTheDocument();
    expect(g.getByText('1.240.000')).toBeInTheDocument();
    expect(g.getByText(t.noKeyLimit)).toBeInTheDocument();
    expect(g.getByRole('button', { name: 'Sửa trần: Request mỗi ngày' })).toBeInTheDocument();
    expect(g.getByRole('button', { name: 'Đặt trần: Token mỗi ngày' })).toBeInTheDocument();
  });

  it('says there is no limit where none can be set', async () => {
    providers = [{ ...openrouter, metrics: [metric({ used: 23, source: 'provider' })] }];
    setup();
    const or = await card('OpenRouter');
    expect(or.getByText('Không giới hạn')).toBeInTheDocument();
    expect(or.queryByText(t.noKeyLimit)).toBeNull();
  });

  it('names the model only when a provider has more than one', async () => {
    providers = [
      {
        ...gemini,
        metrics: [
          metric({ modelId: 'a', modelLabel: 'Flash' }),
          metric({ modelId: 'b', modelLabel: 'Pro', window: 'minute' }),
        ],
      },
    ];
    setup();
    expect(await screen.findByText('Request mỗi ngày · Flash')).toBeInTheDocument();
    expect(screen.getByText('Request mỗi phút · Pro')).toBeInTheDocument();
  });

  it('still draws a provider this client has never heard of', async () => {
    providers = [{ ...openrouter, provider: 'mistral' as ProviderId }];
    setup();
    const unknown = await card('mistral');
    expect(unknown.getByText('23')).toBeInTheDocument();
    const dot = screen.getByRole('region').querySelector('[data-provider="mistral"]');
    expect(dot).toHaveClass('bg-muted-foreground');
  });

  it('offers to edit only the day limits of a model that has both', async () => {
    providers = [
      {
        ...gemini,
        metrics: [
          metric({ modelId: 'a', modelLabel: 'Flash', editable: true }),
          metric({ modelId: 'a', modelLabel: 'Flash', kind: 'tokens', editable: true }),
          metric({ modelId: 'a', modelLabel: 'Flash', window: 'minute', editable: true }),
          metric({ modelId: 'b', modelLabel: 'Pro', editable: true }),
        ],
      },
    ];
    setup();
    await card('Gemini');
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Đặt trần: Request mỗi ngày · Flash',
      'Đặt trần: Token mỗi ngày · Flash',
      null, // "Cập nhật"
    ]);
  });

  it('says which card has no numbers, and keeps the others', async () => {
    providers = [{ provider: 'openrouter', status: 'unavailable', metrics: [] }, gemini];
    setup();
    expect((await card('OpenRouter')).getByText(t.unavailable)).toBeInTheDocument();
    expect((await card('Gemini')).getByText('310')).toBeInTheDocument();
  });

  it('notes what the own count leaves out only when something is counted', async () => {
    providers = [openrouter];
    const { unmount } = setup();
    await card('OpenRouter');
    expect(screen.queryByText(t.countedNote)).toBeNull();
    unmount();
    providers = [openrouter, gemini];
    setup();
    expect(await screen.findByText(t.countedNote)).toBeInTheDocument();
  });

  it('fetches again on "Cập nhật", and says when that fails', async () => {
    const { user } = setup();
    await card('OpenRouter');
    providers = [{ ...openrouter, metrics: [metric({ used: 24, limit: 50 })] }];
    await user.click(screen.getByRole('button', { name: t.refresh }));
    expect(await screen.findByText('24')).toBeInTheDocument();
    apiFetch.mockRejectedValue(new ApiError(0, null));
    await user.click(screen.getByRole('button', { name: t.refresh }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t.refreshFailed);
    expect(screen.getByText('24')).toBeInTheDocument();
  });

  it('offers a retry when nothing could be loaded', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, null));
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: messages.settings.retry }));
    await card('OpenRouter');
  });

  it('says plainly that the role is gone on a 404, with nothing to retry', async () => {
    const { user } = setup();
    await card('OpenRouter');
    apiFetch.mockRejectedValue(new ApiError(404, null));
    await user.click(screen.getByRole('button', { name: t.refresh }));
    expect(await screen.findByText(t.accessLost)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
    expect(screen.queryByRole('region')).toBeNull();
  });
});
