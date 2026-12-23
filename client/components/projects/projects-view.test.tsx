import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '@ai-chatbot/shared';
import messages from '@/messages/vi.json';

const { apiFetch, push } = vi.hoisted(() => ({ apiFetch: vi.fn(), push: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { ApiError } from '@/lib/api';
import { ProjectsView } from './projects-view';
import { detail, renderPage } from './test-utils';

const t = messages.projects;
const summary: ProjectSummary = detail();
let items: ProjectSummary[];
let onPost: (body: { name: string }) => unknown;

beforeEach(() => {
  items = [summary, { ...summary, id: 'p2', name: 'Ôn IELTS', description: '', documentCount: 0 }];
  onPost = (body) => ({ project: detail({ id: 'new', ...body }) });
  push.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_path: string, init?: RequestInit) =>
    init?.method ? onPost(JSON.parse(String(init.body))) : { items, nextCursor: null },
  );
});

describe('ProjectsView', () => {
  it('shows every project as a card that opens it', async () => {
    renderPage(<ProjectsView />);
    const card = await screen.findByRole('link', { name: /Luận văn thạc sĩ/ });
    expect(card).toHaveAttribute('href', '/projects/p1');
    expect(card).toHaveTextContent('Thói quen đọc');
    expect(card).toHaveTextContent('12 cuộc chat · 1 tài liệu');
    expect(screen.getByRole('link', { name: /Ôn IELTS/ })).toHaveTextContent('0 tài liệu');
  });

  it('invites to create the first one', async () => {
    items = [];
    renderPage(<ProjectsView />);
    expect(await screen.findByText(t.empty)).toBeInTheDocument();
  });

  it('creates one and opens it', async () => {
    const { user } = renderPage(<ProjectsView />);
    await user.click(screen.getByRole('button', { name: t.create }));
    const dialog = await screen.findByRole('dialog', { name: t.create });
    await user.click(within(dialog).getByRole('button', { name: t.create }));
    expect(within(dialog).getByText(messages.errors.REQUIRED)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText(t.nameLabel), ' Đồ án ');
    await user.click(within(dialog).getByRole('button', { name: t.create }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/projects/new'));
    const [, init] = apiFetch.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(JSON.parse(init.body)).toEqual({ name: 'Đồ án', description: '' });
  });

  it('keeps the form and says why when it cannot be created', async () => {
    onPost = () => Promise.reject(new ApiError(409, { code: 'LIMIT_REACHED' }));
    const { user } = renderPage(<ProjectsView />);
    await user.click(screen.getByRole('button', { name: t.create }));
    const name = await screen.findByLabelText(t.nameLabel);
    await user.type(name, 'Đồ án{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.LIMIT_REACHED);
    expect(name).toHaveValue('Đồ án');
  });

  it('offers a retry when the list cannot be loaded', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user } = renderPage(<ProjectsView />);
    expect(await screen.findByText(t.loadFailed)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.retry }));
    expect(await screen.findByText('Ôn IELTS')).toBeInTheDocument();
  });
});
