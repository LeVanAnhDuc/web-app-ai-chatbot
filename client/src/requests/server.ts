import { cache } from 'react';
import { cookies } from 'next/headers';
import { ACCESS_COOKIE, type ProjectRef, type PublicUser } from '@ai-chatbot/shared';
import { API_URL } from '@/libs/api';
import type { MessagePage } from './conversations';

export interface ConversationSummary {
  id: string;
  title: string;
  lastMessageAt: string;
}

export type ConversationResult =
  | ({
      status: 'ok';
      conversation: ConversationSummary;
      project: ProjectRef | null;
      /** Ids of the apps switched off in it. */
      pluginsOff: string[];
      /** Whether the AI may search the web in it. */
      webSearch: boolean;
    } & MessagePage)
  /** 404: absent, deleted or someone else's. The only case that means "gone". */
  | { status: 'gone' }
  /** 401 or no cookie: the session may just have expired, so this is NOT "gone" (R3). */
  | { status: 'unauthenticated' };

/**
 * One conversation for a server component, forwarding the access_token cookie.
 * A 401 is reported apart from a 404 so the page can hand it to the SessionGate
 * (which refreshes) instead of telling the user their chat is gone. Anything else
 * (5xx, API unreachable) throws: a failure is not a missing chat.
 */
export async function getConversation(id: string): Promise<ConversationResult> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return { status: 'unauthenticated' };
  const res = await fetch(`${API_URL}/conversations/${encodeURIComponent(id)}`, {
    headers: { Cookie: `${ACCESS_COOKIE}=${token}` },
    cache: 'no-store',
  });
  if (res.status === 401) return { status: 'unauthenticated' };
  if (res.status === 404) return { status: 'gone' };
  if (!res.ok) throw new Error(`GET /conversations/:id failed with HTTP ${res.status}`);
  const data = (await res.json()) as {
    conversation: ConversationSummary;
    project: ProjectRef | null;
    pluginsOff: string[];
    webSearch: boolean;
  } & MessagePage;
  return {
    status: 'ok',
    conversation: data.conversation,
    messages: data.messages,
    olderCursor: data.olderCursor,
    project: data.project,
    pluginsOff: data.pluginsOff,
    webSearch: data.webSearch,
  };
}

/**
 * Current user for server components. Forwards the access_token cookie to
 * GET /auth/me. Returns null when unauthenticated or the API is unreachable —
 * the caller decides whether that means "redirect to /login". Asked once per request,
 * however many layouts need it.
 */
export const getCurrentUser = cache(async (): Promise<PublicUser | null> => {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  try {
    const res = await fetch(`${API_URL}/auth/me`, {
      headers: { Cookie: `${ACCESS_COOKIE}=${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user: PublicUser };
    return data.user;
  } catch {
    return null;
  }
});
