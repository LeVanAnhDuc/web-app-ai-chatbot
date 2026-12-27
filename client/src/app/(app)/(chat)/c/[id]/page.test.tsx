import { isValidElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getConversation, notFound } = vi.hoisted(() => ({
  getConversation: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('@/requests/server', () => ({ getConversation }));
vi.mock('next/navigation', () => ({ notFound }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }));

import { SessionGate } from '@/layouts/SessionGate';
import { SyncedChatView } from '@/components/Chat';
import ConversationPage from '@/app/(app)/(chat)/c/[id]/page';

const ID = '11111111-1111-4111-8111-111111111111';
const params = Promise.resolve({ id: ID });

beforeEach(() => {
  getConversation.mockReset();
  notFound.mockClear();
});

describe('/c/[id] page', () => {
  it('renders the SessionGate on a 401, like the (app) layout, and not notFound (R3)', async () => {
    getConversation.mockResolvedValue({ status: 'unauthenticated' });
    const element = await ConversationPage({ params });
    expect(isValidElement(element)).toBe(true);
    expect((element as { type: unknown }).type).toBe(SessionGate);
    expect(notFound).not.toHaveBeenCalled();
  });

  it('shows the "conversation gone" state only for a 404', async () => {
    getConversation.mockResolvedValue({ status: 'gone' });
    await expect(ConversationPage({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('renders the ChatView for an existing conversation', async () => {
    const messages = [{ id: 'a', role: 'user', parts: [{ type: 'text', text: 'hi' }] }];
    getConversation.mockResolvedValue({
      status: 'ok',
      conversation: { id: ID, title: 'Tiêu đề', lastMessageAt: '2026-12-21T00:00:00.000Z' },
      messages,
      olderCursor: 'c1',
      project: { id: 'p1', name: 'Luận văn' },
      pluginsOff: ['i1'],
    });
    const element = (await ConversationPage({ params })) as {
      type: unknown;
      key: string | null;
      props: Record<string, unknown>;
    };
    expect(element.type).toBe(SyncedChatView);
    expect(element.key).toBe(ID);
    expect(element.props).toMatchObject({
      id: ID,
      initialTitle: 'Tiêu đề',
      initialMessages: messages,
      initialOlderCursor: 'c1',
      project: { id: 'p1', name: 'Luận văn' },
      initialPluginsOff: ['i1'],
      isNew: false,
    });
  });
});
