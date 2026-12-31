import { screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDetail } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const { apiFetch, replace } = vi.hoisted(() => ({ apiFetch: vi.fn(), replace: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => {
  const router = { replace, push: vi.fn() };
  return {
    useRouter: () => router,
    usePathname: () => '/projects/p1',
    useSearchParams: () => new URLSearchParams(),
  };
});

import { ApiError } from '@/libs/api';
import { ProjectView } from './index';
import { detail, renderPage } from '@/test/projects';

const t = messages.projects;
const MODELS = [
  { id: 'm1', provider: 'gemini', label: 'Flash' },
  { id: 'm2', provider: 'groq', label: 'Llama' },
];

let project: ProjectDetail;
let account: string;
let onWrite: (path: string, init: RequestInit) => unknown;

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  project = detail();
  account = 'Mình là lập trình viên.';
  onWrite = (_path, init) => {
    project = { ...project, ...(init.body ? JSON.parse(String(init.body)) : {}) };
    return { project };
  };
  replace.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method) return onWrite(path, init);
    if (path.startsWith('/conversations')) return { items: [], nextCursor: null };
    if (path === '/models') return { models: MODELS, off: [] };
    if (path === '/settings/instructions') return { instructions: account };
    if (path === '/skills') return { skills: [] };
    return { project };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const setup = () => renderPage(<ProjectView id="p1" />);
const writes = () =>
  apiFetch.mock.calls
    .filter(([, init]) => init?.method)
    .map(([path, init]) => [init.method, path, init.body && JSON.parse(init.body)]);
const card = (name: string) => screen.findByRole('region', { name });
const toggle = () => screen.findByRole('switch', { name: t.useAccount });

describe('ProjectView', () => {
  it('shows the name and the description', async () => {
    setup();
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Luận văn thạc sĩ');
    expect(screen.getByText('Thói quen đọc')).toBeInTheDocument();
  });

  it('says so when the project is gone, and offers a retry for any other failure', async () => {
    apiFetch.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND' }));
    const { unmount } = setup();
    expect(await screen.findByText(t.goneTitle)).toBeInTheDocument();
    unmount();
    apiFetch.mockRejectedValue(new ApiError(500, null));
    setup();
    expect(await screen.findByText(t.projectLoadFailed)).toBeInTheDocument();
  });

  it('changes the name and the description from the menu', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: t.menu }));
    await user.click(await screen.findByRole('menuitem', { name: t.edit }));
    const name = await screen.findByLabelText(t.nameLabel);
    expect(name).toHaveValue('Luận văn thạc sĩ');
    await user.clear(name);
    await user.type(name, 'Khoá luận');
    await user.click(screen.getByRole('button', { name: t.save }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Khoá luận'),
    );
    expect(writes()).toEqual([
      ['PATCH', '/projects/p1', { name: 'Khoá luận', description: 'Thói quen đọc' }],
    ]);
  });

  it('names what goes with the project before deleting it', async () => {
    onWrite = () => undefined;
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: t.menu }));
    await user.click(await screen.findByRole('menuitem', { name: t.delete }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('12 cuộc chat và 1 tài liệu');
    await user.click(within(dialog).getByRole('button', { name: t.delete }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/projects'));
    expect(writes()).toEqual([['DELETE', '/projects/p1', undefined]]);
  });
});

describe('instructions card', () => {
  it('edits the instructions with a counter', async () => {
    const { user } = setup();
    const section = await card(t.instructions);
    expect(section).toHaveTextContent('Văn phong học thuật.');
    await user.click(within(section).getByRole('button', { name: t.editInstructions }));
    const box = await screen.findByLabelText(t.instructionsLabel);
    expect(box).toHaveValue('Văn phong học thuật.');
    expect(screen.getByText('20 / 2.000')).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, 'Ngắn gọn.');
    await user.click(screen.getByRole('button', { name: t.save }));
    await waitFor(() => expect(section).toHaveTextContent('Ngắn gọn.'));
    expect(writes()).toEqual([['PATCH', '/projects/p1', { instructions: 'Ngắn gọn.' }]]);
  });

  it('keeps what was typed when saving fails', async () => {
    onWrite = () => Promise.reject(new ApiError(0, null));
    const { user } = setup();
    await user.click(
      within(await card(t.instructions)).getByRole('button', { name: t.editInstructions }),
    );
    const box = await screen.findByLabelText(t.instructionsLabel);
    await user.type(box, ' Thêm.');
    await user.click(screen.getByRole('button', { name: t.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.NETWORK);
    expect(box).toHaveValue('Văn phong học thuật. Thêm.');
  });

  it('shows the account instructions while they are on, and what off means', async () => {
    const { user } = setup();
    expect(await toggle()).toBeChecked();
    const quote = await screen.findByText(`“${account}”`);
    expect(quote.className).toContain('line-clamp-3');
    expect(screen.getByRole('link', { name: t.openAccount })).toHaveAttribute(
      'href',
      '/settings?tab=instructions',
    );

    await user.click(await toggle());
    expect(await toggle()).not.toBeChecked();
    expect(screen.getByText(t.accountOff)).toBeInTheDocument();
    expect(quote).not.toBeInTheDocument();
    expect(writes()).toEqual([['PATCH', '/projects/p1', { useAccountInstructions: false }]]);
  });

  it('a failed toggle goes back with a toast', async () => {
    const error = vi.spyOn(toast, 'error');
    onWrite = () => Promise.reject(new ApiError(0, null));
    const { user } = setup();
    await user.click(await toggle());
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(await toggle()).toBeChecked();
  });

  it('has no switch when the account has no instructions', async () => {
    account = '';
    setup();
    expect(await screen.findByText(t.noAccount)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.writeAccount })).toHaveAttribute(
      'href',
      '/settings?tab=instructions',
    );
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});

describe('documents card', () => {
  const open = async (user: ReturnType<typeof setup>['user']) => {
    await user.click(within(await card(t.documents)).getByRole('button', { name: t.addDocument }));
    return screen.findByRole('dialog', { name: t.documentTitle });
  };
  const picker = (dialog: HTMLElement) => dialog.querySelector<HTMLInputElement>('[type=file]')!;

  it('lists the documents with the characters used', async () => {
    setup();
    const section = await card(t.documents);
    expect(section).toHaveTextContent('de-cuong.md');
    expect(section).toHaveTextContent('8.200 / 20.000 ký tự');
    expect(within(section).getByRole('meter')).toHaveAttribute('aria-valuenow', '8200');
  });

  it('fills the form from a file, for a look before it is stored', async () => {
    onWrite = (_path, init) => {
      const { name } = JSON.parse(String(init.body));
      return { document: { id: 'd2', name, charCount: 8, createdAt: '' } };
    };
    const { user } = setup();
    const dialog = await open(user);
    expect(dialog).toHaveTextContent('Còn 11.800 ký tự cho project này.');
    await user.upload(picker(dialog), new File(['Chương 1'], 'ghi-chu.md'));
    expect(await within(dialog).findByDisplayValue('Chương 1')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(t.documentName)).toHaveValue('ghi-chu.md');
    expect(writes()).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: t.documentTitle }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(writes()).toEqual([
      ['POST', '/projects/p1/documents', { name: 'ghi-chu.md', content: 'Chương 1' }],
    ]);
    const section = await card(t.documents);
    expect(section).toHaveTextContent('ghi-chu.md');
    expect(section).toHaveTextContent('8.208 / 20.000 ký tự');
  });

  it('refuses a file it cannot read, with the reason', async () => {
    const { user } = setup();
    const dialog = await open(user);
    await user.upload(picker(dialog), new File([new Uint8Array([0xff, 0xfe])], 'a.txt'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t.fileEncoding);
    expect(within(dialog).getByLabelText(t.documentContent)).toHaveValue('');
  });

  it('does not add more than fits', async () => {
    project = detail({ documentChars: 19_995 });
    const { user } = setup();
    const dialog = await open(user);
    await user.type(within(dialog).getByLabelText(t.documentName), 'a');
    await user.type(within(dialog).getByLabelText(t.documentContent), '123456');
    expect(dialog).toHaveTextContent(messages.errors.DOCUMENTS_TOO_LONG);
    expect(within(dialog).getByRole('button', { name: t.documentTitle })).toBeDisabled();
  });

  it('removes a document', async () => {
    onWrite = () => undefined;
    const { user } = setup();
    const section = await card(t.documents);
    await user.click(within(section).getByRole('button', { name: 'Xoá de-cuong.md' }));
    await waitFor(() => expect(section).not.toHaveTextContent('de-cuong.md'));
    expect(section).toHaveTextContent('0 / 20.000 ký tự');
    expect(writes()).toEqual([['DELETE', '/projects/p1/documents/d1', undefined]]);
  });
});

describe('default model card', () => {
  it('stores the picked model', async () => {
    const { user } = setup();
    const section = await card(t.defaultModel);
    await user.click(
      await within(section).findByRole('button', { name: messages.chat.chooseModel }),
    );
    await user.click(await screen.findByRole('menuitemradio', { name: /Llama/ }));
    await waitFor(() => expect(section).toHaveTextContent('Llama'));
    expect(writes()).toEqual([['PATCH', '/projects/p1', { defaultModelId: 'm2' }]]);
  });

  it('says so and reads the models again when the picked one was switched off', async () => {
    const error = vi.spyOn(toast, 'error');
    onWrite = () => {
      throw new ApiError(400, {
        code: 'VALIDATION_FAILED',
        fields: { defaultModelId: 'MODEL_UNAVAILABLE' },
      });
    };
    const { user } = setup();
    const section = await card(t.defaultModel);
    await user.click(await within(section).findByRole('button'));
    const asked = apiFetch.mock.calls.filter(([path]) => path === '/models').length;
    await user.click(await screen.findByRole('menuitemradio', { name: /Llama/ }));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.MODEL_UNAVAILABLE));
    expect(apiFetch.mock.calls.filter(([path]) => path === '/models')).toHaveLength(asked + 1);
  });
});
