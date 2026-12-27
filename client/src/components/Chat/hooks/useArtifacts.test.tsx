import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@/libs/chatTransport';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { useAskBeforeUnload } from '@/hooks/useAskBeforeUnload';
import { useArtifacts } from './useArtifacts';

const answer = (id: string, body: string, closed = true): ChatMessage => ({
  id,
  role: 'assistant',
  parts: [
    {
      type: 'text',
      text: `\`\`\`html\n<!doctype html><title>Shop</title>${body}${closed ? '\n```' : ''}`,
    },
  ],
});

function screen(wide: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}
const setup = (messages: ChatMessage[], writing: boolean) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(
    ({ m, w }) => {
      useAskBeforeUnload();
      return useArtifacts(m, w, { id: 'c1', stored: true });
    },
    {
      initialProps: { m: messages, w: writing },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    },
  );
};

describe('useArtifacts', () => {
  beforeEach(() => {
    apiFetch.mockReset().mockResolvedValue({ edits: [] });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens a page that is being written, follows it, and stays closed once closed', () => {
    screen(true);
    const { result, rerender } = setup([answer('1', 'a', false)], true);
    expect(result.current.open).toMatchObject({ version: 0, writing: true });
    rerender({ m: [answer('1', 'ab', false)], w: true });
    expect(result.current.open?.artifact.versions[0]?.code).toContain('ab');

    act(() => result.current.close());
    rerender({ m: [answer('1', 'abc', false)], w: true });
    expect(result.current.open).toBeNull();

    // The next answer opens again, on its own version.
    rerender({ m: [answer('1', 'abc'), answer('2', 'new', false)], w: true });
    expect(result.current.open).toMatchObject({ version: 1, writing: true });
    rerender({ m: [answer('1', 'abc'), answer('2', 'new')], w: false });
    expect(result.current.open).toMatchObject({ version: 1, writing: false });
  });

  it('shows another version of a page that opened by itself', () => {
    screen(true);
    const { result, rerender } = setup([answer('1', 'a'), answer('2', 'b', false)], true);
    rerender({ m: [answer('1', 'a'), answer('2', 'b')], w: false });
    expect(result.current.open?.version).toBe(1);
    act(() => void result.current.setVersion(0));
    expect(result.current.open?.version).toBe(0);
  });

  it('stays open when the title comes after the first lines', () => {
    screen(true);
    const untitled: ChatMessage = {
      id: '2',
      role: 'assistant',
      parts: [{ type: 'text', text: '```html\n<!doctype html>\n<head>' }],
    };
    const { result, rerender } = setup([answer('1', 'a'), untitled], true);
    expect(result.current.open?.artifact.title).toBe('');
    rerender({ m: [answer('1', 'a'), answer('2', 'b', false)], w: true });
    expect(result.current.open).toMatchObject({ artifact: { title: 'Shop' }, version: 1 });
  });

  it('opens nothing by itself on a phone or for stored answers', () => {
    screen(false);
    expect(setup([answer('1', 'a', false)], true).result.current.open).toBeNull();
    screen(true);
    expect(setup([answer('1', 'a')], false).result.current.open).toBeNull();
  });

  it('closes when the message with the page is gone', () => {
    screen(true);
    const { result, rerender } = setup([answer('1', 'a')], false);
    act(() => result.current.cards.show('html:shop', 0));
    expect(result.current.open).not.toBeNull();
    rerender({ m: [], w: false });
    expect(result.current.open).toBeNull();
  });

  it('keeps a draft while the page is closed, and saves it as the newest version', async () => {
    screen(true);
    const { result } = setup([answer('1', 'a'), answer('2', 'b')], false);
    act(() => result.current.cards.show('html:shop', 0));
    await waitFor(() => expect(result.current.editsLoading).toBe(false));
    act(() => result.current.setDraft('<!doctype html><title>Shop</title>a'));
    const unsaved = () => result.current.cards.isUnsaved('<!doctype html><title>Shop</title>a');
    expect(unsaved()).toBe(false);
    const code = '<!doctype html><title>Mine</title>a';
    act(() => result.current.setDraft(code));
    act(() => result.current.close());
    expect(unsaved()).toBe(true);
    const closing = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    act(() => result.current.cards.show('html:shop', 0));
    expect(result.current.draft).toBe(code);

    const edit = { messageId: '1', after: '2', key: 'html:shop', code };
    apiFetch.mockResolvedValue({ edit: { id: 'e1', ...edit } });
    await act(() => result.current.saveDraft(code));
    const [path, init] = apiFetch.mock.lastCall as [string, RequestInit];
    expect([path, JSON.parse(String(init.body))]).toEqual(['/conversations/c1/page-edits', edit]);
    await waitFor(() =>
      expect(result.current.open).toMatchObject({ version: 2, artifact: { title: 'Mine' } }),
    );
    expect(result.current.draft).toBeNull();
    expect(unsaved()).toBe(false);
  });

  it('stays with what the user is changing when the next answer has a page', async () => {
    screen(true);
    const { result, rerender } = setup([answer('1', 'a')], false);
    act(() => result.current.cards.show('html:shop', 0));
    act(() => result.current.setDraft('mine'));
    rerender({ m: [answer('1', 'a'), answer('2', 'b', false)], w: true });
    expect(result.current).toMatchObject({ open: { version: 0 }, draft: 'mine' });
    // Those of an answer that is asked for again would be lost; those of others stay.
    expect(result.current.unsavedFrom('1')).toHaveLength(1);
    expect(result.current.unsavedFrom('2')).toEqual([]);
    act(() => result.current.dropDrafts(result.current.unsavedFrom('1')));
    await waitFor(() => expect(result.current.draft).toBeNull());
  });

  it('shows the same version when older ones come in front of it', () => {
    screen(true);
    const { result, rerender } = setup([answer('2', 'b')], false);
    act(() => result.current.cards.show('html:shop', 0));
    act(() => result.current.setDraft('mine'));
    rerender({ m: [answer('1', 'a'), answer('2', 'b')], w: false });
    expect(result.current).toMatchObject({ open: { version: 1 }, draft: 'mine' });
  });

  it('is not writing when an answer was cut off', () => {
    screen(true);
    const { result } = setup([answer('1', 'a', false)], false);
    act(() => result.current.cards.show('html:shop', 0));
    expect(result.current.open?.writing).toBe(false);
  });
});
