import { QueryClient, type InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { ConversationPage, ConversationSummary } from '@ai-chatbot/shared';
import { bumpConversation, removeConversation, renameInCache } from './useConversations';
import { conversationsKey } from '@/constants/queryKeys';

const c = (id: string, title = id, at = '2026-12-01T00:00:00.000Z'): ConversationSummary => ({
  id,
  title,
  lastMessageAt: at,
});

function seed(pages: ConversationSummary[][]): QueryClient {
  const qc = new QueryClient();
  const data: InfiniteData<ConversationPage, string | null> = {
    pages: pages.map((items, i) => ({
      items,
      nextCursor: i < pages.length - 1 ? `cursor-${i}` : null,
    })),
    pageParams: pages.map((_, i) => (i === 0 ? null : `cursor-${i - 1}`)),
  };
  qc.setQueryData(conversationsKey, data);
  return qc;
}

function ids(qc: QueryClient): string[][] {
  const data = qc.getQueryData<InfiniteData<ConversationPage>>(conversationsKey);
  return data!.pages.map((p) => p.items.map((i) => i.id));
}

const NOW = new Date('2026-12-21T10:00:00.000Z');

describe('bumpConversation', () => {
  it('inserts a new conversation as the first row of page 1', () => {
    const qc = seed([[c('a'), c('b')], [c('z')]]);
    bumpConversation(qc, { id: 'n', title: 'Mới' }, NOW);
    expect(ids(qc)).toEqual([['n', 'a', 'b'], ['z']]);
    const first =
      qc.getQueryData<InfiniteData<ConversationPage>>(conversationsKey)!.pages[0].items[0];
    expect(first).toEqual({ id: 'n', title: 'Mới', lastMessageAt: NOW.toISOString() });
  });

  it('moves an existing conversation from page 2 to the top of page 1', () => {
    const qc = seed([
      [c('a'), c('b')],
      [c('z'), c('y')],
    ]);
    bumpConversation(qc, { id: 'y', title: 'y' }, NOW);
    expect(ids(qc)).toEqual([['y', 'a', 'b'], ['z']]);
  });

  it('does not duplicate a row that is already on page 1', () => {
    const qc = seed([[c('a'), c('b')]]);
    bumpConversation(qc, { id: 'b', title: 'b' }, NOW);
    expect(ids(qc)).toEqual([['b', 'a']]);
  });

  it('keeps the cached title of an existing row (a rename survives the next send)', () => {
    const qc = seed([[c('a', 'Tên đã đổi')]]);
    bumpConversation(qc, { id: 'a', title: 'Tên từ tin nhắn đầu' }, NOW);
    const data = qc.getQueryData<InfiniteData<ConversationPage>>(conversationsKey)!;
    expect(data.pages[0].items[0]).toEqual({
      id: 'a',
      title: 'Tên đã đổi',
      lastMessageAt: NOW.toISOString(),
    });
  });

  it('does nothing when the list was never loaded', () => {
    const qc = new QueryClient();
    bumpConversation(qc, { id: 'n', title: 'x' }, NOW);
    expect(qc.getQueryData(conversationsKey)).toBeUndefined();
  });
});

describe('removeConversation / renameInCache', () => {
  it('removes a row from whichever page holds it', () => {
    const qc = seed([[c('a')], [c('z')]]);
    removeConversation(qc, 'z');
    expect(ids(qc)).toEqual([['a'], []]);
  });

  it('renames in place without reordering', () => {
    const qc = seed([[c('a'), c('b')]]);
    renameInCache(qc, 'b', 'Tên mới');
    const data = qc.getQueryData<InfiniteData<ConversationPage>>(conversationsKey)!;
    expect(data.pages[0].items.map((i) => [i.id, i.title])).toEqual([
      ['a', 'a'],
      ['b', 'Tên mới'],
    ]);
  });
});
