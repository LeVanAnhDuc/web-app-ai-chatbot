import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import type { ModelLimitRow } from '@ai-chatbot/shared';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ApiError } from '@/lib/api';
import { LimitsForm } from './limits-form';
import { renderAdmin } from './test-utils';

const t = messages.admin;
const rows: ModelLimitRow[] = [
  { modelId: 'g', label: 'Flash', provider: 'gemini', dailyTokens: 50_000 },
  {
    modelId: 'o',
    label: 'Nemotron',
    provider: 'openrouter',
    dailyTokens: null,
  },
];

let limits: ModelLimitRow[];
let onWrite: () => unknown;
beforeEach(() => {
  limits = rows;
  onWrite = () => undefined;
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_path: string, init?: RequestInit) =>
    init?.method ? onWrite() : { limits, customAccounts: 3 },
  );
});
afterEach(async () => {
  vi.restoreAllMocks();
  // Let the leave guard's last history move finish, so it cannot reach into the next test.
  await new Promise((r) => setTimeout(r, 30));
});

const setup = () => renderAdmin(() => <LimitsForm />);
const box = (name: string) => screen.findByRole('textbox', { name });
const save = () => screen.getByRole('button', { name: t.saveLimits });
const cancel = () => screen.getByRole('button', { name: t.cancel });
const writes = () => apiFetch.mock.calls.filter(([, init]) => init?.method);

describe('LimitsForm', () => {
  it('shows each model, its limit, and how many accounts have their own', async () => {
    setup();
    expect(await box('Flash')).toHaveValue('50.000');
    expect(await box('Nemotron')).toHaveValue('');
    expect(screen.getByText(/3 tài khoản đang có trần riêng/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
    expect(cancel()).toBeDisabled();
    expect(apiFetch).toHaveBeenCalledWith('/admin/limits');
  });

  it('"Huỷ" puts the saved numbers back', async () => {
    const { user } = setup();
    await user.type(await box('Nemotron'), '40000');
    expect(await box('Nemotron')).toHaveValue('40.000');
    await user.click(cancel());
    expect(await box('Nemotron')).toHaveValue('');
    expect(save()).toBeDisabled();
  });

  it('sends only the changed models, null for an emptied one', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user } = setup();
    await user.clear(await box('Flash'));
    onWrite = () => {
      limits = [{ ...rows[0], dailyTokens: null }, rows[1]];
    };
    await user.click(save());
    expect(writes()).toEqual([
      [
        '/admin/limits',
        {
          method: 'PUT',
          body: JSON.stringify({
            limits: [{ modelId: 'g', dailyTokens: null }],
          }),
        },
      ],
    ]);
    await waitFor(() => expect(success).toHaveBeenCalledWith(t.limitsSaved));
    expect(await box('Flash')).toHaveValue('');
    expect(save()).toBeDisabled();
  });

  it('cannot save while a number is above the maximum', async () => {
    const { user } = setup();
    await user.type(await box('Nemotron'), '2000000000');
    expect(save()).toBeDisabled();
    expect(screen.getByText(messages.errors.LIMIT_INVALID)).toBeInTheDocument();
  });

  it('keeps what was typed when saving fails', async () => {
    const error = vi.spyOn(toast, 'error');
    onWrite = () => {
      throw new ApiError(0, null);
    };
    const { user } = setup();
    await user.type(await box('Nemotron'), '7');
    await user.click(save());
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(await box('Nemotron')).toHaveValue('7');
    expect(save()).toBeEnabled();
  });

  it('shows the plain message when saving finds the role gone', async () => {
    const { user } = setup();
    await user.type(await box('Nemotron'), '7');
    apiFetch.mockRejectedValue(new ApiError(404, null));
    await user.click(save());
    expect(await screen.findByText(t.accessLost)).toBeInTheDocument();
  });

  /** What a refetch does after someone else changed the limits. */
  const changedElsewhere = async (qc: QueryClient, flash: number) => {
    limits = [{ ...rows[0], dailyTokens: flash }, rows[1]];
    await act(() => qc.invalidateQueries());
  };

  it('a refetch moves the untouched boxes and leaves the unsaved ones', async () => {
    const { user, qc } = setup();
    await user.type(await box('Nemotron'), '7');
    await changedElsewhere(qc, 60_000);
    await waitFor(async () => expect(await box('Flash')).toHaveValue('60.000'));
    expect(await box('Nemotron')).toHaveValue('7');
    await user.click(save());
    expect(writes()[0][1]?.body).toBe(
      JSON.stringify({ limits: [{ modelId: 'o', dailyTokens: 7 }] }),
    );
  });

  it('does not hold on to a number typed back to the saved one', async () => {
    const { user, qc } = setup();
    await user.type(await box('Flash'), '1');
    await user.type(await box('Flash'), '{Backspace}');
    expect(save()).toBeDisabled();
    await changedElsewhere(qc, 60_000);
    await waitFor(async () => expect(await box('Flash')).toHaveValue('60.000'));
    expect(save()).toBeDisabled();
  });

  it('lets go of a number once the server has it, however that came to be known', async () => {
    onWrite = () => {
      throw new ApiError(0, null);
    };
    const { user, qc } = setup();
    await user.type(await box('Nemotron'), '7');
    // Applied, but the answer is lost.
    await user.click(save());
    await waitFor(() => expect(save()).toBeEnabled());
    limits = [rows[0], { ...rows[1], dailyTokens: 7 }];
    await act(() => qc.invalidateQueries());
    await waitFor(() => expect(save()).toBeDisabled());
    limits = [rows[0], { ...rows[1], dailyTokens: 9 }];
    await act(() => qc.invalidateQueries());
    await waitFor(async () => expect(await box('Nemotron')).toHaveValue('9'));
    expect(save()).toBeDisabled();
  });

  it('lets go of a number that a refetch brings before the failed save ends', async () => {
    let fail = () => {};
    onWrite = () => new Promise<void>((_, reject) => (fail = () => reject(new ApiError(0, null))));
    const { user, qc } = setup();
    await user.type(await box('Nemotron'), '7');
    await user.click(save());
    limits = [rows[0], { ...rows[1], dailyTokens: 7 }];
    await act(() => qc.invalidateQueries());
    await act(async () => fail());
    limits = [rows[0], { ...rows[1], dailyTokens: 9 }];
    await act(() => qc.invalidateQueries());
    await waitFor(async () => expect(await box('Nemotron')).toHaveValue('9'));
    expect(save()).toBeDisabled();
  });

  it('sends once however often it is submitted', async () => {
    let done = () => {};
    onWrite = () => new Promise<void>((resolve) => (done = resolve));
    const { user } = setup();
    await user.type(await box('Nemotron'), '7');
    const form = save().closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(writes()).toHaveLength(1);
    expect(save()).toBeDisabled();
    await act(async () => done());
  });

  it('keeps a number typed back while the save is on its way', async () => {
    let done = () => {};
    onWrite = () => new Promise<void>((resolve) => (done = resolve));
    const { user } = setup();
    await user.type(await box('Nemotron'), '7');
    await user.click(save());
    await user.clear(await box('Nemotron'));
    limits = [rows[0], { ...rows[1], dailyTokens: 7 }];
    await act(async () => done());
    expect(await box('Nemotron')).toHaveValue('');
    expect(save()).toBeEnabled();
  });

  it('drops a row typed back while another row is being saved', async () => {
    let done = () => {};
    onWrite = () => new Promise<void>((resolve) => (done = resolve));
    const { user, qc } = setup();
    await user.type(await box('Nemotron'), '7');
    await user.click(save());
    await user.type(await box('Flash'), '1');
    await user.type(await box('Flash'), '{Backspace}');
    limits = [rows[0], { ...rows[1], dailyTokens: 7 }];
    await act(async () => done());
    limits = [{ ...rows[0], dailyTokens: 60_000 }, limits[1]];
    await act(() => qc.invalidateQueries());
    await waitFor(async () => expect(await box('Flash')).toHaveValue('60.000'));
    expect(save()).toBeDisabled();
  });

  it('drops a sent row typed back to the saved number when the save fails', async () => {
    let fail = () => {};
    onWrite = () => new Promise<void>((_, reject) => (fail = () => reject(new ApiError(0, null))));
    const { user, qc } = setup();
    await user.type(await box('Nemotron'), '7');
    await user.click(save());
    await user.clear(await box('Nemotron'));
    await act(async () => fail());
    limits = [rows[0], { ...rows[1], dailyTokens: 9 }];
    await act(() => qc.invalidateQueries());
    await waitFor(async () => expect(await box('Nemotron')).toHaveValue('9'));
    expect(save()).toBeDisabled();
  });

  it('asks before leaving with unsaved limits', async () => {
    const anchor = document.createElement('a');
    anchor.href = '/c/a';
    anchor.textContent = 'chat';
    document.body.append(anchor);
    const { user } = setup();
    await user.type(await box('Nemotron'), '7');
    await user.click(anchor);
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.stay }));
    expect(await box('Nemotron')).toHaveValue('7');
    anchor.remove();
  });
});
