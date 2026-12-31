import { screen, waitFor, within } from '@testing-library/react';
import type { ModelSwitch } from '@ai-chatbot/shared';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import { ModelSwitches } from './index';
import { renderAdmin } from '@/test/admin';

const t = messages.admin;
const row = (
  modelId: string,
  label: string,
  provider: ModelSwitch['provider'],
  over: Partial<ModelSwitch> = {},
): ModelSwitch => ({ modelId, label, provider, enabled: true, hasKey: true, ...over });

let models: ModelSwitch[];
let onWrite: () => unknown;
let onRead: () => unknown;
beforeEach(() => {
  models = [
    row('g', 'Flash', 'gemini'),
    row('g2', 'Flash 3.1', 'gemini', { enabled: false }),
    row('o', 'Nemotron', 'openrouter'),
    row('q', 'Qwen', 'groq', { hasKey: false }),
  ];
  onWrite = () => undefined;
  onRead = () => ({ models });
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_path: string, init?: RequestInit) =>
    init?.method ? onWrite() : onRead(),
  );
});
afterEach(() => vi.restoreAllMocks());

const setup = () => renderAdmin(() => <ModelSwitches />);
const find = (name: string) => screen.findByRole('switch', { name });
const writes = () => apiFetch.mock.calls.filter(([, init]) => init?.method);

describe('ModelSwitches', () => {
  it('lists the models by provider, says what state each is in and counts', async () => {
    setup();
    expect(await find('Flash')).toBeChecked();
    expect(await find('Flash')).toHaveAccessibleDescription(t.modelOn);
    expect(await find('Flash 3.1')).not.toBeChecked();
    expect(await find('Flash 3.1')).toHaveAccessibleDescription(t.modelOff);
    expect(await find('Qwen')).not.toBeChecked();
    expect(await find('Qwen')).toBeDisabled();
    expect(await find('Qwen')).toHaveAccessibleDescription(t.modelNoKey);
    expect(
      within(screen.getByRole('region', { name: 'Gemini' })).getAllByRole('switch'),
    ).toHaveLength(2);
    expect(screen.getByText('2 trên 4 model đang dùng được.')).toBeInTheDocument();
  });

  it('switches a model off and on at once', async () => {
    const { user } = setup();
    await user.click(await find('Flash 3.1'));
    await waitFor(async () => expect(await find('Flash 3.1')).toBeChecked());
    await user.click(await find('Flash'));
    await waitFor(async () => expect(await find('Flash')).not.toBeChecked());
    expect(writes().map(([path, init]) => [path, init.method, JSON.parse(init.body)])).toEqual([
      ['/admin/models/g2', 'PUT', { enabled: true }],
      ['/admin/models/g', 'PUT', { enabled: false }],
    ]);
  });

  it('locks the last one that can be used', async () => {
    const { user } = setup();
    await user.click(await find('Flash'));
    await waitFor(async () => expect(await find('Nemotron')).toBeDisabled());
    expect(await find('Nemotron')).toBeChecked();
    expect(await find('Nemotron')).toHaveAccessibleDescription(t.modelLast);
    expect(await find('Flash 3.1')).toBeEnabled();
  });

  it('keeps the switch and says so when it was not saved', async () => {
    const error = vi.spyOn(toast, 'error');
    onWrite = () => {
      throw new ApiError(0, null);
    };
    const { user } = setup();
    await user.click(await find('Flash'));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(await find('Flash')).toBeChecked();
  });

  it('reads the list again when another admin left this one as the last', async () => {
    const error = vi.spyOn(toast, 'error');
    const { user } = setup();
    await find('Flash');
    models = models.map((m) => (m.modelId === 'o' ? { ...m, enabled: false } : m));
    onWrite = () => {
      throw new ApiError(409, { code: 'LAST_MODEL' });
    };
    await user.click(await find('Flash'));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.LAST_MODEL));
    await waitFor(async () => expect(await find('Nemotron')).not.toBeChecked());
    expect(await find('Flash')).toBeDisabled();
  });

  it('says that the account is no longer an admin', async () => {
    onRead = () => {
      throw new ApiError(404, { code: 'NOT_FOUND' });
    };
    setup();
    expect(await screen.findByText(t.accessLost)).toBeInTheDocument();
  });

  it('offers to try again when the list cannot be read', async () => {
    const works = onRead;
    onRead = () => {
      throw new ApiError(0, null);
    };
    const { user } = setup();
    expect(await screen.findByText(t.modelsLoadFailed)).toBeInTheDocument();
    onRead = works;
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await find('Flash')).toBeInTheDocument();
  });
});
