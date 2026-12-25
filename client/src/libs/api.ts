import type { ApiErrorBody } from '@ai-chatbot/shared';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5400/api';

/** Paths whose 401 is a real answer, not an expired session — never refreshed. */
const NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh'];

export class ApiError extends Error {
  readonly status: number;
  /** null = network failure or a non-JSON response. */
  readonly body: ApiErrorBody | null;

  constructor(status: number, body: ApiErrorBody | null) {
    super(body?.code ?? (status === 0 ? 'NETWORK_ERROR' : `HTTP_${status}`));
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

let inFlightRefresh: Promise<boolean> | null = null;

/**
 * Single-flight session refresh: concurrent callers share one POST /auth/refresh
 * (the server rotates the refresh token, so two parallel refreshes would race).
 */
export function refreshOnce(): Promise<boolean> {
  if (!inFlightRefresh) {
    inFlightRefresh = fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        inFlightRefresh = null;
      });
  }
  return inFlightRefresh;
}

/** Set once a redirect has started; the full navigation resets it with the page. */
let redirecting = false;

export function redirectToLogin(): void {
  const { pathname, search } = window.location;
  // Already on an auth page: redirecting would build /login?next=/login. Several
  // parallel callers whose shared refresh failed must also redirect only once.
  if (redirecting || pathname === '/login' || pathname === '/register') return;
  redirecting = true;
  // A full navigation on purpose: it drops all client state of the dead session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?next=${encodeURIComponent(pathname + search)}`);
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  try {
    return await fetch(`${API_URL}${path}`, { ...init, headers, credentials: 'include' });
  } catch {
    throw new ApiError(0, null);
  }
}

async function toError(res: Response): Promise<ApiError> {
  let body: ApiErrorBody | null = null;
  try {
    body = (await res.json()) as ApiErrorBody;
  } catch {
    body = null;
  }
  return new ApiError(res.status, body);
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await send(path, init);

  if (res.status === 401 && !NO_REFRESH_PATHS.includes(path)) {
    if (await refreshOnce()) {
      res = await send(path, init);
    } else {
      redirectToLogin();
      throw await toError(res);
    }
  }

  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(res.status, null);
  }
}
