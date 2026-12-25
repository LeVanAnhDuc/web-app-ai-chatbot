import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ProviderQuota, QuotaMetric } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import { ProviderCards } from '../../mains/ProviderCards';
import { renderAdmin } from '@/test/admin';

const t = messages.admin;
const metric = (over: Partial<QuotaMetric>): QuotaMetric => ({
  kind: 'requests',
  window: 'day',
  modelId: 'g/flash',
  used: 3,
  limit: null,
  source: 'counted',
  observedAt: '2026-12-24T07:02:00.000Z',
  resetsAt: null,
  editable: true,
  ...over,
});

let limit: number | null;
let onWrite: () => unknown;
beforeEach(() => {
  limit = 1000;
  onWrite = () => {
    limit = 2000;
  };
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_path: string, init?: RequestInit) => {
    if (init?.method) return onWrite();
    const providers: ProviderQuota[] = [
      {
        provider: 'gemini',
        status: 'ok',
        metrics: [metric({ limit }), metric({ kind: 'tokens' })],
      },
    ];
    return { providers };
  });
});

async function open() {
  const view = renderAdmin(() => <ProviderCards />);
  const trigger = await screen.findByRole('button', {
    name: 'Sửa trần: Request mỗi ngày',
  });
  await view.user.click(trigger);
  const dialog = within(await screen.findByRole('dialog'));
  const requests = dialog.getByRole('textbox', { name: t.requestsPerDay });
  const tokens = dialog.getByRole('textbox', { name: t.tokensPerDay });
  const save = dialog.getByRole('button', { name: t.saveLimit });
  return { ...view, trigger, dialog, requests, tokens, save };
}
const writes = () => apiFetch.mock.calls.filter(([, init]) => init?.method);

describe('the limit of a key', () => {
  it('starts from the current numbers of the model and sends both', async () => {
    const { user, trigger, requests, tokens, save } = await open();
    expect(requests).toHaveValue('1.000');
    expect(tokens).toHaveValue('');
    await user.clear(requests);
    await user.type(requests, '2000');
    await user.click(save);
    expect(writes()).toEqual([
      [
        '/admin/provider-limits/g%2Fflash',
        {
          method: 'PUT',
          body: JSON.stringify({ requestsPerDay: 2000, tokensPerDay: null }),
        },
      ],
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText(/\/ 2\.000/)).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('sends nothing on "Huỷ" and forgets what was typed', async () => {
    const { user, trigger, requests, dialog } = await open();
    await user.type(requests, '5');
    await user.click(dialog.getByRole('button', { name: t.cancel }));
    expect(writes()).toEqual([]);
    await user.click(trigger);
    expect(await screen.findByRole('textbox', { name: t.requestsPerDay })).toHaveValue('1.000');
  });

  it('cannot save a number above the maximum', async () => {
    const { user, requests, save } = await open();
    await user.clear(requests);
    await user.type(requests, '1000000001');
    expect(save).toBeDisabled();
  });

  it('sends once however often it is submitted', async () => {
    let done = () => {};
    onWrite = () => new Promise<void>((resolve) => (done = resolve));
    const { save } = await open();
    const form = save.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(writes()).toHaveLength(1);
    expect(save).toBeDisabled();
    await act(async () => done());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('stays open and says why when the server refuses', async () => {
    onWrite = () => {
      throw new ApiError(400, {
        code: 'VALIDATION_FAILED',
        fields: { requestsPerDay: 'LIMIT_INVALID' },
      } as never);
    };
    const { user, dialog, save } = await open();
    await user.click(save);
    expect(await dialog.findByRole('alert')).toHaveTextContent(messages.errors.LIMIT_INVALID);
  });
});
