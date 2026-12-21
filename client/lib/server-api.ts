import { cookies } from 'next/headers';
import { ACCESS_COOKIE, type PublicUser } from '@ai-chatbot/shared';
import { API_URL } from './api';

/**
 * Current user for server components. Forwards the access_token cookie to
 * GET /auth/me. Returns null when unauthenticated or the API is unreachable —
 * the caller decides whether that means "redirect to /login".
 */
export async function getCurrentUser(): Promise<PublicUser | null> {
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
}
