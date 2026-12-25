import type { InfiniteData } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CompareEvent,
  ConversationPage,
  ConversationSummary,
  ProjectDetail,
} from '@ai-chatbot/shared';
import messages from '@/messages/vi.json';

const { apiFetch, router, path } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  // Next follows native history calls; here each test moves the path itself.
  path: { value: '/projects/p1', listeners: new Set<() => void>() },
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useRouter: () => router,
    usePathname: () =>
      useSyncExternalStore(
        (fn) => {
          path.listeners.add(fn);
          return () => path.listeners.delete(fn);
        },
        () => path.value,
      ),
    useSearchParams: () => new URLSearchParams(),
  };
});

import { Sidebar } from '@/components/app/sidebar';
import { TopBarSlotContext } from '@/components/app/top-bar-slot';
import { SyncedChatView } from '@/components/chat/synced-chat-view';
import type { ChatMessage } from '@/lib/chat-transport';
import { ApiError } from '@/lib/api';
import { markChanged } from '@/lib/changed-conversations';
import { conversationsKey } from '@/constants/query-keys';
import { MODEL_STORAGE_KEY } from '@/lib/models';
import { InstructionsCard } from './instructions-card';
import { ProjectView } from './project-view';
import { detail, renderPage } from './test-utils';

const t = messages.projects;
const MODELS = ['m1', 'm2', 'm3'].map((id) => ({
  id,
  provider: 'gemini',
  label: `Model ${id}`,
  descriptionKey: 'models.gemini-flash-lite.description',
}));
const fetchMock = vi.fn();
let project: ProjectDetail;
let conversations: ConversationSummary[];
let onPatch: () => Promise<unknown>;

function go(to: string) {
  path.value = to;
  path.listeners.forEach((fn) => fn());
}

/** An answer that streams until `finish`. */
function streaming() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const chunk = (c: object) =>
    controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(c)}\n\n`));
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
        chunk({ type: 'start', messageMetadata: { modelId: 'm1' } });
        chunk({ type: 'text-start', id: 't1' });
        chunk({ type: 'text-delta', id: 't1', delta: 'Phần đầu' });
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
  return {
    response,
    finish() {
      chunk({ type: 'text-delta', id: 't1', delta: ' và phần cuối' });
      chunk({ type: 'text-end', id: 't1' });
      chunk({ type: 'finish' });
      controller.close();
    },
  };
}

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1');
  path.value = '/projects/p1';
  project = detail({ defaultModelId: 'm2' });
  conversations = [
    { id: 'c1', title: 'Dàn ý chương 1', lastMessageAt: new Date().toISOString() },
  ];
  onPatch = async () => ({ project });
  router.replace.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH' && url.startsWith('/projects')) return onPatch();
    if (init?.method === 'PATCH') {
      conversations = [{ ...conversations[0]!, ...JSON.parse(String(init.body)) }];
      return { conversation: conversations[0] };
    }
    if (init?.method) return undefined;
    if (url.startsWith('/conversations')) {
      const items = url.includes('projectId=p1') ? conversations : [];
      return { items, nextCursor: null };
    }
    if (url === '/models') return { models: MODELS };
    if (url === '/settings/instructions') return { instructions: 'Chung' };
    if (url === '/skills') return { skills: [] };
    if (url === '/usage/today') return { resetsAt: '2099-01-01T00:00:00.000Z', models: [] };
    return { project };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

/** A page with the top bar and the sidebar around it, as in the app shell. */
function Shell({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <>
      <Sidebar user={{ id: 'u', email: 'a@b.co', role: 'user' }} />
      <header ref={setSlot} />
      <main>
        <TopBarSlotContext value={slot}>{children}</TopBarSlotContext>
      </main>
    </>
  );
}
const openProject = () =>
  renderPage(
    <Shell>
      <ProjectView id="p1" />
    </Shell>,
  );
const openChat = (over: Partial<React.ComponentProps<typeof SyncedChatView>> = {}) =>
  renderPage(
    <Shell>
      <SyncedChatView
        id="c1"
        initialMessages={[]}
        initialOlderCursor={null}
        initialTitle="Dàn ý chương 1"
        isNew={false}
        project={{ id: 'p1', name: 'Luận văn thạc sĩ' }}
        {...over}
      />
    </Shell>,
  );

const main = () => within(screen.getByRole('main'));
const topBar = () => within(screen.getByRole('banner'));
const box = () => screen.findByRole('textbox', { name: messages.chat.composerLabel });
/** The picker under the composer; the project page has another one in its settings. */
const modelButton = () =>
  main()
    .getAllByRole('button', { name: /^Model m\d$/ })
    .find((el) => !el.closest('section'))!;
/** The composer's "+"; adding a document on the project page has the same name. */
const addButton = () =>
  main()
    .getAllByRole('button', { name: messages.chat.add })
    .find((el) => !el.closest('section'))!;
const list = () => main().findByRole('region', { name: t.conversations });
const bodyOf = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body as string);
const projectRow = () =>
  within(screen.getByRole('navigation')).getByRole('link', { name: t.title });
const titlesOf = (data?: InfiniteData<ConversationPage>) =>
  data?.pages.flatMap((p) => p.items).map((c) => c.title);

const answered = (modelId: string): ChatMessage[] => [
  { id: 'u', role: 'user', parts: [{ type: 'text', text: 'hỏi' }] },
  {
    id: 'a',
    role: 'assistant',
    parts: [{ type: 'text', text: 'đáp' }],
    metadata: { modelId, status: 'complete' },
  },
];

describe('chat on a project page', () => {
  it('turns into the chat in place: same stream, URL /c/<id>, projectId sent', async () => {
    const answer = streaming();
    fetchMock.mockResolvedValue(answer.response);
    const pushState = vi.spyOn(window.history, 'pushState');
    const { user, qc } = openProject();
    expect(await box()).toHaveAttribute('placeholder', t.composerPlaceholder);
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m2'));
    await user.type(await box(), 'Viết dàn ý{Enter}');

    expect(await screen.findByText('Phần đầu')).toBeInTheDocument();
    const { conversationId } = bodyOf(0);
    expect(bodyOf(0)).toMatchObject({ isNew: true, projectId: 'p1', modelId: 'm2' });
    // A new entry, so Back leads to the project page.
    expect(pushState).toHaveBeenCalledExactlyOnceWith(null, '', `/c/${conversationId}`);
    act(() => go(`/c/${conversationId}`));
    expect(main().queryByRole('heading', { name: 'Luận văn thạc sĩ' })).not.toBeInTheDocument();
    expect(main().queryByRole('region', { name: t.documents })).not.toBeInTheDocument();
    expect(await box()).toHaveFocus();

    answer.finish();
    expect(await screen.findByText('Phần đầu và phần cuối')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(topBar().getByRole('link', { name: 'Luận văn thạc sĩ' })).toHaveAttribute(
      'href',
      '/projects/p1',
    );
    expect(screen.getByRole('banner')).toHaveTextContent('Luận văn thạc sĩ / Viết dàn ý');
    expect(projectRow()).toHaveAttribute('aria-current', 'page');
    // Only the project's own list knows it.
    expect(titlesOf(qc.getQueryData(conversationsKey))).toEqual([]);
  });

  it('adds the conversation to the list of its project at once, not to the sidebar', async () => {
    fetchMock.mockResolvedValue(streaming().response);
    const { user, qc } = openProject();
    await list();
    await user.type(await box(), 'Viết dàn ý{Enter}');
    await screen.findByText('Phần đầu');
    expect(titlesOf(qc.getQueryData([...conversationsKey, 'p1']))).toEqual([
      'Viết dàn ý',
      'Dàn ý chương 1',
    ]);
    expect(titlesOf(qc.getQueryData(conversationsKey))).toEqual([]);
  });

  it('Back shows the project page again with an empty composer', async () => {
    fetchMock.mockResolvedValue(streaming().response);
    const { user } = openProject();
    await user.type(await box(), 'Viết dàn ý{Enter}');
    await screen.findByText('Phần đầu');
    act(() => go(window.location.pathname));
    act(() => go('/projects/p1'));
    expect(await main().findByRole('heading', { level: 1 })).toHaveTextContent('Luận văn thạc sĩ');
    expect(await box()).toHaveValue('');
    expect(screen.queryByText('Phần đầu')).not.toBeInTheDocument();
  });

  it('Forward onto that chat hands over to its own page', async () => {
    openProject();
    await box();
    window.history.replaceState(null, '', '/c/x');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/c/x'));
  });

  it('waits for a switch on its way before asking', async () => {
    fetchMock.mockResolvedValue(streaming().response);
    let saved!: () => void;
    onPatch = () =>
      new Promise((resolve) => {
        saved = () => resolve({ project: { ...project, useAccountInstructions: false } });
      });
    const { user } = openProject();
    await user.click(await screen.findByRole('switch'));
    await user.type(await box(), 'Hỏi ngay{Enter}');
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).not.toHaveBeenCalled();
    saved();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  describe('when a setting it waits for cannot be saved', () => {
    let fail: () => void;
    const SKILL = { id: 's1', name: 'dich', description: 'd', instructions: 'i' };
    beforeEach(() => {
      onPatch = () => new Promise((_, reject) => (fail = () => reject(new ApiError(0, null))));
      const serve = apiFetch.getMockImplementation()!;
      apiFetch.mockImplementation(async (url: string, init?: RequestInit) =>
        url === '/skills' ? { skills: [SKILL] } : serve(url, init),
      );
      fetchMock.mockImplementation(async () => streaming().response);
    });

    it('gives the text and its skill back instead of sending', async () => {
      const error = vi.spyOn(toast, 'error');
      const { user } = openProject();
      await user.click(await screen.findByRole('switch'));
      await user.type(await box(), '/dich');
      await user.click(await screen.findByRole('option', { name: /dich/ }));
      await user.type(await box(), 'Hỏi ngay{Enter}');
      await waitFor(async () => expect(await screen.findByRole('article')).toBeInTheDocument());
      fail();
      await waitFor(async () => expect(await box()).toHaveValue('Hỏi ngay'));
      expect(screen.getByRole('button', { name: 'Bỏ skill /dich' })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(error).toHaveBeenCalledExactlyOnceWith(messages.errors.NETWORK);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(main().getByRole('heading', { level: 1 })).toHaveTextContent('Luận văn thạc sĩ');

      // Sending again works, and starts the conversation.
      await user.type(await box(), '{Enter}');
      expect(await screen.findByText('Phần đầu')).toBeInTheDocument();
      expect(bodyOf(0)).toMatchObject({ isNew: true, skillId: 's1' });
    });

    it('an edit opens again with what was typed, and "tạo lại" keeps the answer', async () => {
      const { user } = renderPage(
        <Shell>
          <InstructionsCard project={project} />
          <SyncedChatView
            id="c1"
            initialMessages={answered('m3')}
            initialOlderCursor={null}
            initialTitle="T"
            isNew={false}
            project={{ id: 'p1', name: 'Luận văn thạc sĩ' }}
          />
        </Shell>,
      );
      await waitFor(() => expect(modelButton()).toHaveTextContent('Model m3'));
      await user.click(await screen.findByRole('switch'));
      await user.click(screen.getByRole('button', { name: messages.chat.edit }));
      const edit = await screen.findByDisplayValue('hỏi');
      await user.type(edit, ' lại');
      await user.click(screen.getByRole('button', { name: messages.chat.sendAgain }));
      fail();
      expect(await screen.findByDisplayValue('hỏi lại')).toBeInTheDocument();
      expect(screen.getByText('đáp')).toBeInTheDocument();
      expect(await box()).toHaveValue('');

      await user.click(screen.getByRole('button', { name: messages.chat.editCancel }));
      await user.click(await screen.findByRole('switch'));
      await user.click(screen.getByRole('button', { name: messages.chat.regenerate }));
      fail();
      expect(await screen.findByText('đáp')).toBeInTheDocument();
      await waitFor(() => expect(modelButton()).toBeEnabled());
      expect(screen.queryByText(messages.chat.stopped)).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(await box()).toHaveValue('');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('the project link opened in a new tab leaves the chat alone', async () => {
    const answer = streaming();
    fetchMock.mockResolvedValue(answer.response);
    const { user } = openProject();
    await user.type(await box(), 'Viết dàn ý{Enter}');
    await screen.findByText('Phần đầu');
    act(() => go(window.location.pathname));
    fireEvent.click(topBar().getByRole('link'), { ctrlKey: true });
    answer.finish();
    expect(await screen.findByText('Phần đầu và phần cuối')).toBeInTheDocument();
  });

  it('keeps a skill message that is refused in the box', async () => {
    fetchMock.mockResolvedValue(
      new Response('{"code":"VALIDATION_FAILED","fields":{"skillId":"SKILL_NOT_FOUND"}}', {
        status: 400,
      }),
    );
    const { user } = openProject();
    await user.type(await box(), 'Viết dàn ý{Enter}');
    await waitFor(async () => expect(await box()).toHaveValue('Viết dàn ý'));
    expect(main().getByRole('heading', { level: 1 })).toHaveTextContent('Luận văn thạc sĩ');
  });
});

describe('comparing on a project page', () => {
  const c = messages.chat;
  const pair: CompareEvent[] = [
    {
      type: 'start',
      compareId: 'c1',
      sides: [
        { messageId: 'l', modelId: 'm2' },
        { messageId: 'r', modelId: 'm1' },
      ],
    },
    { type: 'delta', side: 0, text: 'Câu trái' },
    { type: 'delta', side: 1, text: 'Câu phải' },
    { type: 'end', side: 0, status: 'complete' },
    { type: 'end', side: 1, status: 'complete' },
    { type: 'done' },
  ];
  const bothAnswer = () =>
    new Response(pair.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200 });
  type User = ReturnType<typeof openProject>['user'];
  async function turnOn(user: User) {
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m2'));
    await user.click(addButton());
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(c.compare) }));
  }
  const column = (id: string) =>
    within(document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!);

  it('starts the chat in the project, as a normal first message does', async () => {
    fetchMock.mockImplementation(async () => bothAnswer());
    const pushState = vi.spyOn(window.history, 'pushState');
    const { user, qc } = openProject();
    await list();
    await turnOn(user);
    // Still the project page, with its settings and two pickers.
    expect(main().getByRole('region', { name: t.documents })).toBeInTheDocument();
    expect(main().getByRole('button', { name: /^Model thứ nhất: Model m2/ })).toBeInTheDocument();
    expect(await box()).toHaveAttribute('placeholder', t.composerPlaceholder);

    await user.type(await box(), 'Viết dàn ý{Enter}');
    expect(await screen.findByText('Câu trái')).toBeInTheDocument();
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/chat\/compare$/);
    const { conversationId } = bodyOf(0);
    expect(bodyOf(0)).toMatchObject({ isNew: true, projectId: 'p1', modelIds: ['m2', 'm1'] });
    // A new entry, so Back leads to the project page.
    expect(pushState).toHaveBeenCalledExactlyOnceWith(null, '', `/c/${conversationId}`);
    expect(main().queryByRole('region', { name: t.documents })).not.toBeInTheDocument();
    expect(screen.getByRole('banner')).toHaveTextContent('Luận văn thạc sĩ / Viết dàn ý');
    expect(titlesOf(qc.getQueryData([...conversationsKey, 'p1']))).toEqual([
      'Viết dàn ý',
      'Dàn ý chương 1',
    ]);
    expect(titlesOf(qc.getQueryData(conversationsKey))).toEqual([]);
    expect(await box()).toHaveAttribute('placeholder', c.pickFirst);
  });

  it('picking changes the model of this chat only', async () => {
    localStorage.setItem(MODEL_STORAGE_KEY, 'm3');
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/chat/compare') ? bothAnswer() : streaming().response,
    );
    const { user } = openProject();
    await turnOn(user);
    // The remembered model is not the project's: the second one is the first other in the list.
    await user.type(await box(), 'Viết dàn ý{Enter}');
    await screen.findByText('Câu phải');
    await user.click(await column('r').findByRole('button', { name: c.pick }));
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m1'));
    expect(localStorage.getItem(MODEL_STORAGE_KEY)).toBe('m3');
    await user.type(await box(), 'Tiếp{Enter}');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(1)).toMatchObject({ modelId: 'm1', isNew: false });
    expect(bodyOf(1)).not.toHaveProperty('projectId');
  });

  it('waits for a setting on its way before asking', async () => {
    fetchMock.mockImplementation(async () => bothAnswer());
    let saved!: () => void;
    onPatch = () =>
      new Promise((resolve) => {
        saved = () => resolve({ project: { ...project, useAccountInstructions: false } });
      });
    const { user } = openProject();
    await turnOn(user);
    await user.click(await screen.findByRole('switch'));
    await user.type(await box(), 'Hỏi ngay{Enter}');
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).not.toHaveBeenCalled();
    saved();
    await screen.findByText('Câu trái');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives the text and its skill back when that setting cannot be saved', async () => {
    fetchMock.mockImplementation(async () => bothAnswer());
    let fail!: () => void;
    onPatch = () => new Promise((_, reject) => (fail = () => reject(new ApiError(0, null))));
    const serve = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/skills'
        ? { skills: [{ id: 's1', name: 'dich', description: 'd', instructions: 'i' }] }
        : serve(url, init),
    );
    const error = vi.spyOn(toast, 'error');
    const { user } = openProject();
    await turnOn(user);
    await user.click(await screen.findByRole('switch'));
    await user.type(await box(), '/dich');
    await user.click(await screen.findByRole('option', { name: /dich/ }));
    await user.type(await box(), 'Hỏi ngay{Enter}');
    fail();
    await waitFor(async () => expect(await box()).toHaveValue('Hỏi ngay'));
    expect(screen.getByRole('button', { name: 'Bỏ skill /dich' })).toBeInTheDocument();
    expect(error).toHaveBeenCalledExactlyOnceWith(messages.errors.NETWORK);
    expect(screen.queryByText(c.answered)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(main().getByRole('heading', { level: 1 })).toHaveTextContent('Luận văn thạc sĩ');

    // Still comparing; sending again starts the conversation.
    await user.type(await box(), '{Enter}');
    expect(await screen.findByText('Câu trái')).toBeInTheDocument();
    expect(bodyOf(0)).toMatchObject({ isNew: true, projectId: 'p1', skillId: 's1' });
  });

  it('asked again but not sent for that reason: the question stays, with its way to ask', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    let fail!: () => void;
    onPatch = () => new Promise((_, reject) => (fail = () => reject(new ApiError(0, null))));
    const { user } = renderPage(
      <Shell>
        <InstructionsCard project={project} />
        <SyncedChatView
          id="c1"
          initialMessages={answered('m2')}
          initialOlderCursor={null}
          initialTitle="T"
          isNew={false}
          project={{ id: 'p1', name: 'Luận văn thạc sĩ' }}
        />
      </Shell>,
    );
    await turnOn(user);
    await user.type(await box(), 'Hỏi lại{Enter}');
    await screen.findByRole('alert');
    await user.click(await screen.findByRole('switch'));
    await user.click(screen.getByRole('button', { name: c.retry }));
    fail();
    await waitFor(() => expect(screen.getByRole('button', { name: c.retry })).toBeEnabled());
    expect(screen.getByText('Hỏi lại')).toBeInTheDocument();
    expect(await box()).toHaveValue('');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockImplementation(async () => bothAnswer());
    await user.click(screen.getByRole('button', { name: c.retry }));
    await screen.findByText('Câu trái');
    expect(bodyOf(1).message).toEqual(bodyOf(0).message);
  });

  it('opens its "+" menu downward, and upward once it is a chat', async () => {
    fetchMock.mockImplementation(async () => streaming().response);
    const { user } = openProject();
    const open = async () => {
      await user.click(addButton());
      return screen.findByRole('menu');
    };
    await box();
    expect(await open()).toHaveAttribute('data-side', 'bottom');
    await user.keyboard('{Escape}');
    await user.type(await box(), 'Viết dàn ý{Enter}');
    await screen.findByText('Phần đầu');
    expect(await open()).toHaveAttribute('data-side', 'top');
  });
});

describe('conversations of a project', () => {
  it('are listed on its page, and can be renamed', async () => {
    const { user } = openProject();
    const section = await list();
    const row = await within(section).findByRole('link', { name: /Dàn ý chương 1/ });
    expect(row).toHaveAttribute('href', '/c/c1');
    expect(row).toHaveTextContent(messages.app.groupToday);
    await user.click(within(section).getByRole('button', { name: messages.app.rowMenu }));
    await user.click(await screen.findByRole('menuitem', { name: messages.app.rename }));
    const input = await within(section).findByRole('textbox');
    await user.clear(input);
    await user.type(input, 'Tên mới{Enter}');
    expect(await within(section).findByRole('link', { name: /Tên mới/ })).toBeInTheDocument();
  });

  it('can be deleted', async () => {
    const { user } = openProject();
    const section = await list();
    await user.click(await within(section).findByRole('button', { name: messages.app.rowMenu }));
    await user.click(await screen.findByRole('menuitem', { name: messages.app.delete }));
    conversations = [];
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: messages.app.delete,
      }),
    );
    expect(await within(section).findByText(t.noConversations)).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('a conversation of a project opened again', () => {
  it('starts on the model of its last answer, and a pick there stays there', async () => {
    localStorage.setItem(MODEL_STORAGE_KEY, 'm1');
    const { user } = openChat({ initialMessages: answered('m3') });
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m3'));
    await user.click(modelButton());
    await user.click(await screen.findByRole('menuitemradio', { name: /Model m2/ }));
    expect(modelButton()).toHaveTextContent('Model m2');
    expect(localStorage.getItem(MODEL_STORAGE_KEY)).toBe('m1');
  });

  it('follows the newer messages when Back showed an out-of-date page', async () => {
    markChanged('c1');
    const serve = apiFetch.getMockImplementation()!;
    const newer = answered('m1').map((m) => ({ ...m, id: `${m.id}2` }));
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/conversations/c1' ? { messages: newer, olderCursor: null } : serve(url, init),
    );
    openChat({ initialMessages: answered('m3') });
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m1'));
  });

  it('but not once another model was picked', async () => {
    markChanged('c1');
    const serve = apiFetch.getMockImplementation()!;
    let load!: () => void;
    const newer = answered('m1').map((m) => ({ ...m, id: `${m.id}2` }));
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/conversations/c1'
        ? new Promise((r) => (load = () => r({ messages: newer, olderCursor: null })))
        : serve(url, init),
    );
    const { user } = openChat({ initialMessages: answered('m3') });
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m3'));
    await user.click(modelButton());
    await user.click(await screen.findByRole('menuitemradio', { name: /Model m2/ }));
    await act(async () => load());
    expect(modelButton()).toHaveTextContent('Model m2');
  });

  it('falls back to the project default when that model is gone', async () => {
    localStorage.setItem(MODEL_STORAGE_KEY, 'm1');
    openChat({ initialMessages: answered('gone') });
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m2'));
  });

  it('outside a project the remembered choice still decides', async () => {
    localStorage.setItem(MODEL_STORAGE_KEY, 'm1');
    openChat({ initialMessages: answered('m3'), project: null });
    act(() => go('/c/c1'));
    await waitFor(() => expect(modelButton()).toHaveTextContent('Model m1'));
    expect(projectRow()).not.toHaveAttribute('aria-current');
    expect(topBar().queryByRole('link')).not.toBeInTheDocument();
  });

  it('says it is gone when its project was deleted', async () => {
    fetchMock.mockResolvedValue(new Response('{"code":"NOT_FOUND"}', { status: 404 }));
    const { user } = openChat({ initialMessages: answered('m3') });
    await waitFor(() => expect(modelButton()).toBeEnabled());
    await user.type(await box(), 'còn không{Enter}');
    expect(await screen.findByText(messages.chat.goneTitle)).toBeInTheDocument();
  });
});
