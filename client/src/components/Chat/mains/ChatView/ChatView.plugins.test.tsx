import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode } from 'react';
import type { InstalledPlugin, ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import type { ChatMessage } from '@/libs/chatTransport';

const model = (id: string): ModelInfo => ({
  id,
  provider: 'gemini',
  label: `Model ${id}`,
  descriptionKey: 'models.gemini-flash-lite.description',
});
const MODELS = [model('m1'), model('m2')];
let chosen = MODELS[0];
vi.mock('@/hooks/useModels', () => ({
  useModels: () => ({
    models: MODELS,
    voice: { listen: false, speak: false },
    status: 'ready',
    retry: vi.fn(),
  }),
  useSelectedModel: () => [chosen, vi.fn()],
}));

import { ChatView } from './index';
import { toolPart, withUsage } from '@/test/chat';
import { installedOf, notionLost } from '@/test/plugins';

const t = messages.chat;
const tp = messages.plugins;
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const text = (id: string) => [
  { type: 'text-start', id },
  { type: 'text-delta', id, delta: `đáp ${id}` },
  { type: 'text-end', id },
];
function chatStream(...chunks: object[]) {
  const all = [{ type: 'start', messageId: crypto.randomUUID() }, ...chunks, { type: 'finish' }];
  return new Response(all.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}

let installed: InstalledPlugin[] | null;
let chat: ((init: RequestInit) => Response | Promise<Response>)[];
let compare: ((init: RequestInit) => Response | Promise<Response>)[];
let put: () => Response | Promise<Response>;
let stored: () => Response | Promise<Response>;

beforeEach(() => {
  chosen = MODELS[0];
  installed = [
    installedOf(),
    installedOf({ id: 'i-context7', catalogId: 'context7', name: 'Context7' }),
    installedOf({ id: 'i-off', name: 'Tắt hẳn', enabled: false }),
  ];
  chat = [];
  compare = [];
  put = () => new Response(null, { status: 204 });
  stored = () => json({}, 500);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (url.endsWith('/chat/compare')) return compare.shift()!(init);
    if (url.endsWith('/chat')) return chat.shift()!(init);
    if (url.endsWith('/api/plugins')) {
      return installed ? json({ plugins: installed }) : json({ code: 'INTERNAL' }, 500);
    }
    if (init.method === 'PUT') return put();
    if (url.endsWith('/pick')) return new Response(null, { status: 204 });
    return stored();
  });
  vi.stubGlobal('fetch', withUsage(fetchMock));
});
afterEach(() => vi.unstubAllGlobals());

function setup(props: Partial<React.ComponentProps<typeof ChatView>> = {}) {
  const id = props.id ?? crypto.randomUUID();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { unmount } = render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>
        <ChatView
          id={id}
          initialMessages={[]}
          initialOlderCursor={null}
          initialTitle={null}
          isNew
          {...props}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
    { wrapper: StrictMode },
  );
  return { id, unmount, user: userEvent.setup({ delay: null }) };
}
type U = ReturnType<typeof userEvent.setup>;

const OLD: ChatMessage[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hỏi' }] },
  {
    id: 'a1',
    role: 'assistant',
    parts: [{ type: 'text', text: 'đáp' }],
    metadata: { modelId: 'm1', status: 'complete' },
  },
];
const existing = { isNew: false, initialMessages: OLD, initialTitle: 'T' };

const appsItem = () => screen.findByRole('menuitem', { name: new RegExp(`^${tp.title}`) });
const toggle = (name: string) => screen.findByRole('menuitemcheckbox', { name });
async function openApps(user: U) {
  await user.click(screen.getByRole('button', { name: t.add }));
  await user.click(await appsItem());
}
/** Opens the menu, flips one app and closes it again. */
async function flip(user: U, name: string) {
  await openApps(user);
  await user.click(await toggle(name));
  await user.keyboard('{Escape}');
}
const send = async (user: U, value: string) =>
  user.type(screen.getByRole('textbox', { name: t.composerLabel }), `${value}{Enter}`);
const calls = (end: string) => fetchMock.mock.calls.filter((c) => String(c[0]).endsWith(end));
const bodies = (end: string) =>
  calls(end).map((c) => JSON.parse(String((c[1] as RequestInit).body)));
const puts = () =>
  fetchMock.mock.calls
    .filter((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')
    .map((c) => [
      String(c[0]).split('/').at(-1),
      JSON.parse(String((c[1] as RequestInit).body)).enabled,
    ]);

describe('ChatView: apps in the "+" menu', () => {
  it('asks for the apps only when the menu opens, and counts those that are on', async () => {
    const { user } = setup({ ...existing, initialPluginsOff: ['i-context7'] });
    expect(calls('/plugins')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: t.add }));
    expect(await screen.findByText('1 đang bật')).toBeInTheDocument();
    await user.click(await appsItem());
    expect(await toggle('Context7')).not.toBeChecked();
    expect(await toggle('DeepWiki')).toBeChecked();
    // Off everywhere: not for one conversation to decide.
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Tắt hẳn' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: tp.add })).toHaveAttribute('href', '/plugins');
  });

  it('says when no app is installed, and still leads to them', async () => {
    installed = [];
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: t.add }));
    await waitFor(async () => expect(await appsItem()).toHaveTextContent(tp.emptyInstalled));
    await user.click(await appsItem());
    expect(screen.getByRole('menuitem', { name: tp.add })).toBeInTheDocument();
  });

  it('a lost app has no switch: it says so and leads to its page in a new tab', async () => {
    installed = [notionLost()];
    const { user } = setup();
    await openApps(user);
    const lost = await screen.findByRole('menuitem', { name: /Notion/ });
    expect(lost).toHaveTextContent('Mất kết nối');
    expect(lost).toHaveAttribute('href', '/plugins/i-notion');
    // The text in the box must survive it.
    expect(lost).toHaveAttribute('target', '_blank');
    expect(lost).toHaveAccessibleName(/mở tab mới/);
    expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
    expect(screen.queryByText(tp.noneUsable)).toBeNull();
  });

  it('a lost app that is off or no longer supported is not shown', async () => {
    installed = [
      { ...notionLost(), enabled: false },
      { ...notionLost(), id: 'i-old', name: 'Cũ', supported: false },
    ];
    const { user } = setup();
    await openApps(user);
    expect(await screen.findByText(tp.noneUsable)).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Notion|Cũ/ })).toBeNull();
  });

  it('offers to load the list again, and keeps the keyboard in the menu', async () => {
    installed = null;
    const { user } = setup();
    await openApps(user);
    const retry = await screen.findByRole('menuitem', { name: t.retry });
    expect(screen.getByText(tp.loadFailed)).toBeInTheDocument();
    installed = [installedOf()];
    await user.click(retry);
    expect(await toggle('DeepWiki')).toBeChecked();
    expect(screen.getByRole('menuitem', { name: new RegExp(tp.inChat) })).toHaveFocus();
  });

  it('is off while two models are compared, and says why', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: t.add }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(t.compare) }));
    await user.click(screen.getByRole('button', { name: t.add }));
    const item = await appsItem();
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent('Không dùng ứng dụng khi so sánh');
    await user.click(item);
    expect(screen.queryByRole('menuitem', { name: tp.add })).toBeNull();
  });

  describe('with a chat-only model', () => {
    const note = t.chatOnlyNote.replace('{model}', 'Model m1');
    beforeEach(() => {
      chosen = { ...MODELS[0], chatOnly: true };
    });

    it('says that the apps that are on are left out, and closes their menu', async () => {
      const { user } = setup();
      expect(await screen.findByText(note)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: t.add }));
      const item = await appsItem();
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveTextContent(tp.notWithModel);
    });

    it('says nothing when every app is off here', async () => {
      setup({ ...existing, initialPluginsOff: ['i-deepwiki', 'i-context7'] });
      await waitFor(() => expect(calls('/plugins').length).toBeGreaterThan(0));
      await act(async () => {});
      expect(screen.queryByText(note)).toBeNull();
    });
  });

  it('saves a switch of an existing chat at once, and puts it back when that fails', async () => {
    const { user } = setup(existing);
    await openApps(user);
    await user.click(await toggle('DeepWiki'));
    // It stays open for the next one.
    expect(await toggle('DeepWiki')).not.toBeChecked();
    await waitFor(() => expect(puts()).toEqual([['i-deepwiki', false]]));
    put = () => json({ code: 'INTERNAL' }, 500);
    await user.click(await toggle('Context7'));
    await waitFor(() => expect(puts()).toHaveLength(2));
    await waitFor(async () => expect(await toggle('Context7')).toBeChecked());
  });

  it('holds a message back until the switch before it is saved', async () => {
    let saved!: (res: Response) => void;
    put = () => new Promise((resolve) => (saved = resolve));
    chat = [() => chatStream(...text('1'))];
    const { user } = setup(existing);
    await flip(user, 'DeepWiki');
    await send(user, 'tiếp');
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(calls('/chat')).toHaveLength(0);
    await act(async () => saved(new Response(null, { status: 204 })));
    await screen.findByText('đáp 1');
    expect(bodies('/chat')[0]).not.toHaveProperty('pluginsOff');
  });

  it('gives the message back when the switch before it could not be saved', async () => {
    let failed!: (res: Response) => void;
    put = () => new Promise((resolve) => (failed = resolve));
    const { user } = setup(existing);
    await flip(user, 'DeepWiki');
    await send(user, 'tiếp');
    await act(async () => failed(json({ code: 'INTERNAL' }, 500)));
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: t.composerLabel })).toHaveValue('tiếp'),
    );
    expect(calls('/chat')).toHaveLength(0);
  });

  it('sends nothing when stop is pressed while a message waits for a switch', async () => {
    let saved!: (res: Response) => void;
    put = () => new Promise((resolve) => (saved = resolve));
    const reached = vi.fn();
    chat = [
      async (init) => {
        // As the browser does: a request that is already aborted never leaves.
        init.signal?.throwIfAborted();
        reached();
        return chatStream(...text('1'));
      },
    ];
    const { user } = setup(existing);
    await flip(user, 'DeepWiki');
    await send(user, 'tiếp');
    await user.click(screen.getByRole('button', { name: t.stop }));
    await act(async () => saved(new Response(null, { status: 204 })));
    await waitFor(() => expect(screen.queryByRole('button', { name: t.stop })).toBeNull());
    expect(reached).not.toHaveBeenCalled();
    expect(screen.getByText('tiếp')).toBeInTheDocument();
    expect(screen.getByText(t.stopped)).toBeInTheDocument();
  });

  it('sends the switches of a new chat with the first message, and not after', async () => {
    chat = [() => chatStream(...text('1')), () => chatStream(...text('2'))];
    const { user } = setup();
    await flip(user, 'DeepWiki');
    expect(puts()).toEqual([]);
    await send(user, 'một');
    await screen.findByText('đáp 1');
    await send(user, 'hai');
    await screen.findByText('đáp 2');
    const [first, second] = bodies('/chat');
    expect(first).toMatchObject({ isNew: true, pluginsOff: ['i-deepwiki'] });
    expect(second).not.toHaveProperty('pluginsOff');
    expect(puts()).toEqual([]);
    // The conversation exists now: saved at once.
    await flip(user, 'DeepWiki');
    await waitFor(() => expect(puts()).toEqual([['i-deepwiki', true]]));
  });

  it('carries the present switches when a failed first message is sent again', async () => {
    chat = [() => json({ code: 'PLUGIN_TOO_MANY_TOOLS' }, 400), () => chatStream(...text('1'))];
    const { user } = setup();
    await flip(user, 'DeepWiki');
    await send(user, 'một');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      messages.errors.PLUGIN_TOO_MANY_TOOLS,
    );
    put = () => json({ code: 'NOT_FOUND' }, 404); // no such conversation yet
    await flip(user, 'Context7');
    await user.click(screen.getByRole('button', { name: t.retry }));
    await screen.findByText('đáp 1');
    expect(bodies('/chat')[1]).toMatchObject({
      isNew: true,
      pluginsOff: ['i-deepwiki', 'i-context7'],
    });
  });

  it('saves a switch pressed while the first message is on its way', async () => {
    let answer!: (res: Response) => void;
    chat = [() => new Promise((resolve) => (answer = resolve))];
    const { user } = setup();
    await send(user, 'một');
    await waitFor(() => expect(calls('/chat')).toHaveLength(1));
    await flip(user, 'DeepWiki');
    expect(puts()).toEqual([]);
    await act(async () => answer(chatStream(...text('1'))));
    await waitFor(() => expect(puts()).toEqual([['i-deepwiki', false]]));
  });

  it('sends them with a first comparison, and saves at once after it', async () => {
    const events = [
      {
        type: 'start',
        compareId: 'c1',
        sides: [
          { messageId: 'l', modelId: 'm1' },
          { messageId: 'r', modelId: 'm2' },
        ],
      },
      { type: 'delta', side: 0, text: 'câu l' },
      { type: 'delta', side: 1, text: 'câu r' },
      { type: 'end', side: 0, status: 'complete' },
      { type: 'end', side: 1, status: 'complete' },
      { type: 'done' },
    ];
    compare = [() => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''))];
    const { user } = setup();
    await flip(user, 'DeepWiki');
    await user.click(screen.getByRole('button', { name: t.add }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(t.compare) }));
    await send(user, 'một');
    await screen.findByText('câu l');
    expect(bodies('/chat/compare')[0]).toMatchObject({ isNew: true, pluginsOff: ['i-deepwiki'] });
    await user.click(screen.getAllByRole('button', { name: t.pick })[0]!);
    await waitFor(() => expect(screen.getByRole('button', { name: t.add })).toBeEnabled());
    await flip(user, 'DeepWiki');
    await waitFor(() => expect(puts()).toEqual([['i-deepwiki', true]]));
  });

  // The menu is locked while a comparison runs, so this is the first moment a switch can change
  // after a first comparison left: nobody knows yet whether it created the conversation.
  it('saves a switch flipped after a first comparison was stopped, before the next message', async () => {
    compare = [
      (init) =>
        new Promise((_, reject) =>
          init.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
        ),
    ];
    chat = [() => chatStream(...text('1'))];
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: t.add }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(t.compare) }));
    await send(user, 'một');
    await waitFor(() => expect(calls('/chat/compare')).toHaveLength(1));
    expect(screen.getByRole('button', { name: t.add })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: t.stop }));
    await user.click(await screen.findByRole('button', { name: t.compareOff }));
    await flip(user, 'DeepWiki');
    expect(puts()).toEqual([]);
    await send(user, 'hai');
    await screen.findByText('đáp 1');
    const order = fetchMock.mock.calls.map((c) => String(c[0]).split('/').at(-1));
    expect(order.indexOf('i-deepwiki')).toBeGreaterThan(order.indexOf('compare'));
    expect(order.indexOf('i-deepwiki')).toBeLessThan(order.indexOf('chat'));
    expect(puts()[0]).toEqual(['i-deepwiki', false]);
    expect(bodies('/chat')[0]).toMatchObject({ isNew: true, pluginsOff: ['i-deepwiki'] });
  });

  it('keeps a switch saved while the stored state is still being read (browser Back)', async () => {
    const first = setup(existing);
    await flip(first.user, 'DeepWiki');
    await waitFor(() => expect(puts()).toHaveLength(1));
    first.unmount();
    const reads: ((res: Response) => void)[] = [];
    stored = () => new Promise((resolve) => reads.push(resolve));
    const { user } = setup({
      ...existing,
      id: first.id,
      initialPluginsOff: ['i-deepwiki'],
    });
    await openApps(user);
    await user.click(await toggle('Context7'));
    await waitFor(() => expect(puts()).toHaveLength(2));
    await act(async () => {
      for (const read of reads) {
        read(json({ messages: OLD, olderCursor: null, pluginsOff: ['i-deepwiki'] }));
      }
    });
    expect(await toggle('Context7')).not.toBeChecked();
    expect(await toggle('DeepWiki')).not.toBeChecked();
  });

  it('shows the stored switches when the page comes back as it first was (browser Back)', async () => {
    const first = setup(existing);
    await flip(first.user, 'DeepWiki');
    await waitFor(() => expect(puts()).toHaveLength(1));
    first.unmount();
    stored = () => json({ messages: OLD, olderCursor: null, pluginsOff: ['i-deepwiki'] });
    const { user } = setup({ ...existing, id: first.id });
    await openApps(user);
    await waitFor(async () => expect(await toggle('DeepWiki')).not.toBeChecked());
  });
});

describe('ChatView: app steps in an answer', () => {
  const { toolCallId, toolName, toolMetadata, input } = toolPart();
  const call = { toolCallId, toolName, toolMetadata, dynamic: true };

  it('shows a live answer with its steps in order', async () => {
    chat = [
      () =>
        chatStream(
          { type: 'start-step' },
          ...text('1'),
          { type: 'tool-input-available', ...call, input },
          { type: 'tool-output-available', toolCallId, output: 'kết quả', dynamic: true },
          { type: 'finish-step' },
          { type: 'start-step' },
          ...text('2'),
        ),
    ];
    const { user } = setup(existing);
    await send(user, 'tiếp');
    await screen.findByText('đáp 2');
    expect(screen.getAllByRole('article').at(-1)).toHaveTextContent(
      /đáp 1.*DeepWiki · Hỏi về repo.*đáp 2/,
    );
  });

  it('keeps the steps of an answer that is stopped before any text', async () => {
    chat = [
      (init) => {
        const chunks = [
          { type: 'start', messageId: 'a2' },
          { type: 'start-step' },
          { type: 'tool-input-available', ...call, input },
        ];
        const body = new ReadableStream({
          start(out) {
            const data = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('');
            out.enqueue(new TextEncoder().encode(data));
            init.signal?.addEventListener('abort', () =>
              out.error(new DOMException('x', 'AbortError')),
            );
          },
        });
        return new Response(body, {
          headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
        });
      },
    ];
    const { user } = setup(existing);
    await send(user, 'tiếp');
    await screen.findByRole('button', { name: /DeepWiki.*đang chạy/ });
    await user.click(screen.getByRole('button', { name: t.stop }));
    expect(await screen.findByText(t.stopped)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /DeepWiki.*không chạy được/ })).toBeInTheDocument();
  });
});
