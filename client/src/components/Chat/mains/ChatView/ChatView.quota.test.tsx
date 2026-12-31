import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { CompareEvent, ModelInfo, ModelUsage } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import type { ChatMessage } from '@/libs/chatTransport';
import { markSigningOut } from '@/libs/signingOut';
import { clearRateLimited, isRateLimited } from '@/libs/rateLimitedModels';

const model = (id: string, provider: ModelInfo['provider'], label: string): ModelInfo => ({
  id,
  provider,
  label,
  descriptionKey: 'models.gemini-flash-lite.description',
});
const A = model('ma', 'gemini', 'Model A');
const B = model('mb', 'openrouter', 'Model B');

const modelsState = vi.hoisted(() => ({
  models: [] as ModelInfo[],
  status: 'ready' as const,
  retry: vi.fn(),
}));
vi.mock('@/hooks/useModels', async () => {
  const { useState } = await import('react');
  return {
    useModels: () => ({ named: modelsState.models, ...modelsState }),
    useSelectedModel: (models: ModelInfo[]) => {
      const [id, setId] = useState<string | null>(null);
      return [models.find((m) => m.id === id) ?? models[0] ?? null, setId];
    },
  };
});
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { ChatView } from './index';
import { withUsage } from '@/test/chat';

const t = messages.chat;
const SKILL = { id: 's1', name: 'dich', description: 'd', instructions: 'i' };
const RESETS = 'Hạn mức làm mới lúc 07:00.';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const refused = (...modelIds: string[]) => json({ code: 'QUOTA_EXCEEDED', modelIds }, 429);
const sse = (events: object[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
const answer = (text: string) =>
  sse([
    { type: 'start', messageId: `r-${text}` },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: text },
    { type: 'text-end', id: 't1' },
    { type: 'finish' },
  ]);

const pair: CompareEvent[] = [
  {
    type: 'start',
    compareId: 'c1',
    sides: [
      { messageId: 'l', modelId: A.id },
      { messageId: 'r', modelId: B.id },
    ],
  },
  { type: 'delta', side: 0, text: 'câu l' },
  { type: 'end', side: 0, status: 'complete' },
  { type: 'end', side: 1, status: 'error', errorCode: 'PROVIDER_TIMEOUT' },
  { type: 'done' },
];

const fetchMock = vi.fn();
const usage = vi.fn<() => Response | Promise<Response>>();
/** What `/chat` and `/chat/compare` answer, in turn. */
let answers: ((init: RequestInit) => Response | Promise<Response>)[];

const limited = (m: ModelInfo, used: number): ModelUsage => ({
  modelId: m.id,
  label: m.label,
  provider: m.provider,
  used,
  limit: 50_000,
  turns: 1,
});
const serveUsage = (...models: ModelUsage[]) =>
  usage.mockImplementation(() => json({ resetsAt: '2099-01-01T00:00:00.000Z', models }));

beforeEach(() => {
  modelsState.models = [A, B];
  modelsState.retry.mockReset();
  toast.mockReset();
  toast.error.mockReset();
  clearRateLimited();
  answers = [];
  usage.mockReset();
  serveUsage();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    if (url.endsWith('/skills')) return json({ skills: [SKILL] });
    if (url.endsWith('/plugins')) return json({ plugins: [] }); // the "+" menu opened
    return answers.shift()!(init);
  });
  vi.stubGlobal('fetch', withUsage(fetchMock, usage));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const user = (id: string): ChatMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: `hỏi ${id}` }],
});
const reply = (id: string): ChatMessage => ({
  id,
  role: 'assistant',
  parts: [{ type: 'text', text: `đáp ${id}` }],
  metadata: { modelId: A.id, status: 'complete' },
});
const STORED = [user('u1'), reply('a1'), user('u2'), reply('a2')];

let qc: QueryClient;
function setup(initial: ChatMessage[] = []) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>
        <ChatView
          id={crypto.randomUUID()}
          initialMessages={initial}
          initialOlderCursor={null}
          initialTitle={initial.length === 0 ? null : 'T'}
          isNew={initial.length === 0}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return userEvent.setup({ delay: null });
}
type U = ReturnType<typeof setup>;

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const box = () => screen.getByRole('textbox', { name: t.composerLabel });
const announced = () =>
  screen
    .getAllByRole('status')
    .map((el) => el.textContent)
    .join('');
const bodies = () =>
  fetchMock.mock.calls
    .filter((c) => /\/chat(\/compare)?$/.test(String(c[0])))
    .map((c) => JSON.parse((c[1] as RequestInit).body as string));
const texts = () =>
  screen.getAllByRole('article').map((a) => a.textContent!.match(/(hỏi|đáp) \w\d/)?.[0]);
async function choose(u: U, name: RegExp) {
  await u.click(await screen.findByRole('menuitemradio', { name }));
}
async function turnOnCompare(u: U) {
  await u.click(button(t.add));
  await u.click(await screen.findByRole('menuitem', { name: new RegExp(t.compare) }));
}

describe('ChatView: the model was switched off meanwhile (FR-49)', () => {
  it('reads the models again and sends the same question with one that is left', async () => {
    const gone = { code: 'VALIDATION_FAILED', fields: { modelId: 'MODEL_UNAVAILABLE' } };
    answers = [() => json(gone, 400), () => answer('đáp mới')];
    modelsState.retry.mockImplementation(() => {
      modelsState.models = [B];
    });
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.MODEL_UNAVAILABLE);
    expect(modelsState.retry).toHaveBeenCalledTimes(1);

    await u.click(button(t.switchModel));
    expect(screen.queryByRole('menuitemradio', { name: /Model A/ })).toBeNull();
    // The only one left is already selected: choosing it still sends.
    await choose(u, /Model B/);
    expect(await screen.findByText('đáp mới')).toBeInTheDocument();
    const [first, second] = bodies();
    expect(second).toEqual({ ...first, modelId: B.id });
    expect(screen.getAllByText('hỏi gì')).toHaveLength(1);
  });
});

describe('ChatView: daily quota used up (FR-22)', () => {
  it('names the model and the reset time, then sends the same message with another model', async () => {
    answers = [() => refused(A.id), () => answer('đáp mới')];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Bạn đã dùng hết hạn mức hôm nay của Model A');
    expect(alert).toHaveTextContent(RESETS);
    expect(within(alert).queryByRole('button', { name: t.retry })).toBeNull();
    // That badge is about the provider.
    expect(isRateLimited(A.id)).toBe(false);

    await u.click(button(t.switchModel));
    await choose(u, /Model B/);
    expect(await screen.findByText('đáp mới')).toBeInTheDocument();
    const [first, second] = bodies();
    // Nothing was stored, so the conversation is still a new one.
    expect(second).toEqual({ ...first, modelId: B.id });
    expect(second.isNew).toBe(true);
    expect(screen.getAllByText('hỏi gì')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names the refused model after another one is chosen, and sends with that one', async () => {
    answers = [() => refused(A.id), () => answer('đáp mới')];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await screen.findByRole('alert');
    await u.click(button(/^Model A/));
    await choose(u, /Model B/);
    expect(screen.getByRole('alert')).toHaveTextContent('của Model A');
    expect(bodies()).toHaveLength(1);

    await u.click(button(t.switchModel));
    await choose(u, /Model B/);
    expect(await screen.findByText('đáp mới')).toBeInTheDocument();
    expect(bodies()[1].modelId).toBe(B.id);
  });

  it('sends with the model chosen by hand before the button, for a provider error too', async () => {
    answers = [() => json({ code: 'PROVIDER_TIMEOUT' }, 504), () => answer('đáp mới')];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await screen.findByRole('alert');
    await u.click(button(/^Model A/));
    await choose(u, /Model B/);
    await u.click(button(t.switchModel));
    await choose(u, /Model B/);
    await screen.findByText('đáp mới');
    expect(bodies()[1].modelId).toBe(B.id);
  });

  it('names the refused model when another one was chosen while the request ran', async () => {
    let refuse!: (r: Response) => void;
    answers = [() => new Promise<Response>((resolve) => (refuse = resolve))];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await u.click(button(/^Model A/));
    await choose(u, /Model B/);
    await act(async () => refuse(refused(A.id)));
    expect(await screen.findByRole('alert')).toHaveTextContent('của Model A');
  });

  it('offers no other model when there is none', async () => {
    modelsState.models = [A];
    answers = [() => refused(A.id)];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(RESETS);
    expect(screen.queryByRole('button', { name: t.switchModel })).toBeNull();
  });

  it('a refused edit deletes nothing and opens again with the typed text and skill', async () => {
    answers = [() => refused(A.id)];
    const withSkill = { ...user('u1'), metadata: { skillName: 'dich' } };
    const u = setup([withSkill, ...STORED.slice(1)]);
    await u.click(screen.getAllByRole('button', { name: t.edit })[0]!);
    const editBox = () => screen.getByRole('textbox', { name: t.edit });
    await u.type(editBox(), '!{Enter}');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Bạn đã dùng hết hạn mức hôm nay của Model A', {
        description: RESETS,
      }),
    );
    expect(editBox()).toHaveValue('hỏi u1!');
    expect(button('Bỏ skill /dich')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    await u.keyboard('{Escape}');
    expect(texts()).toEqual(['hỏi u1', 'đáp a1', 'hỏi u2', 'đáp a2']);
  });

  it('a refused edit that may have gone through before stays, and goes on with another model', async () => {
    answers = [
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => refused(A.id),
      () => answer('đáp mới'),
    ];
    const u = setup(STORED);
    await u.click(screen.getAllByRole('button', { name: t.edit })[1]!);
    await u.type(screen.getByRole('textbox', { name: t.edit }), '!{Enter}');
    await u.click(await screen.findByRole('button', { name: t.retry }));
    await u.click(await screen.findByRole('button', { name: t.switchModel }));
    await choose(u, /Model B/);
    await screen.findByText('đáp mới');
    const [first, , third] = bodies();
    expect(third).toEqual({ ...first, modelId: B.id });
    expect(third.replaceFrom).toBe('u2');
  });

  it('names the model that was asked when the refusal names none', async () => {
    answers = [() => refused()];
    const u = setup(STORED);
    await u.click(screen.getAllByRole('button', { name: t.edit })[0]!);
    await u.type(screen.getByRole('textbox', { name: t.edit }), '!{Enter}');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Bạn đã dùng hết hạn mức hôm nay của Model A',
        expect.anything(),
      ),
    );
  });

  it('a refused regenerate gives the old answer back', async () => {
    answers = [() => refused(A.id), () => answer('đáp mới')];
    const u = setup(STORED);
    await u.click(button(t.regenerate));
    expect(await screen.findByRole('alert')).toHaveTextContent('của Model A');
    expect(texts()).toEqual(['hỏi u1', 'đáp a1', 'hỏi u2', 'đáp a2']);
    await u.click(button(t.switchModel));
    await choose(u, /Model B/);
    await screen.findByText('đáp mới');
    expect(bodies()[1]).toMatchObject({ trigger: 'regenerate-message', modelId: B.id });
  });

  describe('comparing', () => {
    it('gives the question back with its skill, and stays on', async () => {
      answers = [() => refused(B.id)];
      const u = setup();
      await turnOnCompare(u);
      await u.type(box(), '/di');
      await screen.findByRole('option', { name: /dich/ });
      await u.type(screen.getByLabelText(t.composerLabel), '{Enter}câu này{Enter}');

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('Bạn đã dùng hết hạn mức hôm nay của Model B', {
          description: RESETS,
        }),
      );
      await waitFor(() => expect(box()).toHaveValue('câu này'));
      expect(button('Bỏ skill /dich')).toBeInTheDocument();
      expect(screen.queryByRole('article')).toBeNull();
      expect(button(t.compareOff)).toBeInTheDocument();
      expect(modelsState.retry).not.toHaveBeenCalled();
    });

    it.each([
      ['both are used up', [A.id, B.id]],
      ['the refusal names none', []],
    ])('names both models when %s', async (_, modelIds) => {
      answers = [() => refused(...modelIds)];
      const u = setup();
      await turnOnCompare(u);
      await u.type(box(), 'câu này{Enter}');
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Bạn đã dùng hết hạn mức hôm nay của Model A và Model B',
          expect.anything(),
        ),
      );
    });

    it.each([
      ['QUOTA_EXCEEDED', () => refused(A.id)],
      [
        'MODEL_UNAVAILABLE',
        () => json({ code: 'VALIDATION_FAILED', fields: { modelIds: 'MODEL_UNAVAILABLE' } }, 400),
      ],
      [
        'SKILL_NOT_FOUND',
        () => json({ code: 'VALIDATION_FAILED', fields: { skillId: 'SKILL_NOT_FOUND' } }, 400),
      ],
    ])('a refusal is not announced as an answer: %s', async (_, respond) => {
      answers = [respond];
      const u = setup(STORED);
      await turnOnCompare(u);
      await u.type(box(), 'câu này{Enter}');
      await waitFor(() => expect(box()).toHaveValue('câu này'));
      expect(announced()).toBe('');
    });

    it('answers that come after a refusal are announced', async () => {
      answers = [() => refused(A.id), () => sse(pair)];
      const u = setup();
      await turnOnCompare(u);
      await u.type(box(), 'câu này{Enter}');
      await waitFor(() => expect(box()).toHaveValue('câu này'));
      await u.type(box(), '{Enter}');
      await screen.findByText('câu l');
      await waitFor(() => expect(announced()).toBe(t.compareReady));
    });

    it('asked again, the question may be stored: it stays on screen', async () => {
      answers = [() => Promise.reject(new TypeError('Failed to fetch')), () => refused(A.id)];
      const u = setup();
      await turnOnCompare(u);
      await u.type(box(), 'câu này{Enter}');
      await u.click(await screen.findByRole('button', { name: t.retry }));
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(screen.getByRole('article')).toHaveTextContent('câu này');
      expect(box()).toHaveValue('');
      expect(button(t.compareOff)).toBeInTheDocument();
    });
  });
});

describe('ChatView: another model is picked while one is answering', () => {
  /** Asks Model A, then picks Model B before anything came back. */
  async function askThenPick(...later: (() => Response)[]) {
    let respond!: (r: Response) => void;
    answers = [() => new Promise<Response>((resolve) => (respond = resolve)), ...later];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await waitFor(() => expect(bodies()).toHaveLength(1));
    await u.click(button(/^Model A/));
    await choose(u, /Model B/);
    return { u, respond: (r: Response) => act(async () => respond(r)) };
  }
  const failed = (errorText: string) => sse([{ type: 'start' }, { type: 'error', errorText }]);

  it('keeps naming the one that answers', async () => {
    const { respond } = await askThenPick();
    expect(screen.getByText('Model A đang trả lời…')).toBeInTheDocument();
    expect(document.querySelector('[data-rail]')).toHaveAttribute('data-provider', 'gemini');
    await respond(answer('đáp mới'));
  });

  it('names the next one once that is asked', async () => {
    const { u, respond } = await askThenPick(() => failed('PROVIDER_TIMEOUT'));
    await respond(answer('đáp mới'));
    await screen.findByText('đáp mới');
    await u.type(box(), 'hỏi nữa{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('OpenRouter phản hồi quá lâu');
  });

  it('blames the provider that failed, and sends with the picked one', async () => {
    const { u, respond } = await askThenPick(() => answer('đáp mới'));
    await respond(failed('PROVIDER_TIMEOUT'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini phản hồi quá lâu');
    await u.click(button(t.switchModel));
    await choose(u, /Model B/);
    await screen.findByText('đáp mới');
    expect(bodies().map((b) => b.modelId)).toEqual([A.id, B.id]);
  });

  it('marks the one that was rate limited, not the picked one', async () => {
    const { u, respond } = await askThenPick();
    await respond(failed('PROVIDER_RATE_LIMITED'));
    await screen.findByRole('alert');
    await u.click(button(/^Model B/));
    expect(await screen.findByRole('menuitemradio', { name: /Model A/ })).toHaveTextContent(
      t.rateLimitedBadge,
    );
    expect(screen.getByRole('menuitemradio', { name: /Model B/ })).not.toHaveTextContent(
      t.rateLimitedBadge,
    );
  });

  it('names the one that was asked when a used-up refusal names none', async () => {
    const { respond } = await askThenPick();
    await respond(refused());
    expect(await screen.findByRole('alert')).toHaveTextContent('của Model A');
  });

  it('keeps the name on an answer stopped before any text', async () => {
    answers = [
      (init) =>
        new Promise<Response>((_, reject) =>
          init.signal!.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          ),
        ),
    ];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await waitFor(() => expect(bodies()).toHaveLength(1));
    await u.click(button(t.stop));
    await screen.findByText(t.stopped);
    await u.click(button(/^Model A/));
    await choose(u, /Model B/);
    expect(screen.getAllByRole('article').at(-1)).toHaveTextContent('Model A');
  });
});

describe('ChatView: what is left today', () => {
  it('is in the picker, and in both when comparing', async () => {
    serveUsage(limited(A, 31_000), limited(B, 50_000));
    const u = setup();
    await u.click(button(/^Model A/));
    const item = await screen.findByRole('menuitemradio', { name: /Model A/ });
    await waitFor(() => expect(item).toHaveTextContent('Còn 19.000 token hôm nay'));
    await u.keyboard('{Escape}');

    await turnOnCompare(u);
    await u.click(button(new RegExp(`^${t.compareSecond}`)));
    expect(await screen.findByRole('menuitemradio', { name: /Model B/ })).toHaveTextContent(
      'Đã hết hôm nay · làm mới lúc 07:00',
    );
  });

  it('is left out when it cannot be loaded, and the chat goes on', async () => {
    usage.mockImplementation(() => json({ code: 'INTERNAL' }, 500));
    answers = [() => answer('đáp mới')];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await screen.findByText('đáp mới');
    await u.click(button(/^Model A/));
    expect(await screen.findByRole('menu')).not.toHaveTextContent(/hôm nay/);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['complete', () => answer('đáp mới')],
    ['failed', () => sse([{ type: 'start' }, { type: 'error', errorText: 'PROVIDER_TIMEOUT' }])],
    ['refused', () => refused(A.id)],
    ['compared', () => sse(pair)],
  ])('is fetched again once a turn has ended: %s', async (how, respond) => {
    let go!: () => void;
    answers = [() => new Promise<Response>((resolve) => (go = () => resolve(respond())))];
    const u = setup();
    if (how === 'compared') await turnOnCompare(u);
    await u.type(box(), 'hỏi gì{Enter}');
    await waitFor(() => expect(bodies()).toHaveLength(1));
    expect(usage).toHaveBeenCalledTimes(1);
    await act(async () => go());
    await waitFor(() => expect(usage).toHaveBeenCalledTimes(2));
  });

  it('is fetched again when a picker opens, once at a time', async () => {
    const u = setup();
    await waitFor(() => expect(usage).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    await u.click(button(/^Model A/));
    await waitFor(() => expect(usage).toHaveBeenCalledTimes(2));
    await u.keyboard('{Escape}');
    expect(usage).toHaveBeenCalledTimes(2);

    await turnOnCompare(u);
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    let finish!: (r: Response) => void;
    usage.mockImplementation(() => new Promise<Response>((resolve) => (finish = resolve)));
    await u.click(button(new RegExp(`^${t.compareFirst}`)));
    await waitFor(() => expect(usage).toHaveBeenCalledTimes(3));
    await u.keyboard('{Escape}');
    await u.click(button(new RegExp(`^${t.compareSecond}`)));
    await screen.findByRole('menu');
    expect(usage).toHaveBeenCalledTimes(3);
    await act(async () => finish(json({ resetsAt: '2099-01-01T00:00:00.000Z', models: [] })));
  });

  it('is fetched again when the error panel opens the picker', async () => {
    answers = [() => refused(A.id)];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await screen.findByRole('alert');
    await waitFor(() => expect(usage).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    await u.click(button(t.switchModel));
    await waitFor(() => expect(usage).toHaveBeenCalledTimes(3));
  });

  it('is not fetched any more once signed out', async () => {
    let go!: () => void;
    answers = [() => new Promise<Response>((resolve) => (go = () => resolve(answer('đáp mới'))))];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await waitFor(() => expect(bodies()).toHaveLength(1));
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    markSigningOut(qc);
    await act(async () => go());
    await screen.findByText('đáp mới');
    await u.click(button(/^Model A/));
    await screen.findByRole('menu');
    expect(invalidate).not.toHaveBeenCalled();
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it('is fetched again after a stop', async () => {
    answers = [
      (init) =>
        new Promise<Response>((_, reject) =>
          init.signal!.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          ),
        ),
    ];
    const u = setup();
    await u.type(box(), 'hỏi gì{Enter}');
    await waitFor(() => expect(bodies()).toHaveLength(1));
    await u.click(button(t.stop));
    await waitFor(() => expect(usage).toHaveBeenCalledTimes(2));
  });
});
