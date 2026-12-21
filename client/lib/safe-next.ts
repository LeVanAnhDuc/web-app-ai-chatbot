const AUTH_PAGES = ['/login', '/register'];
const PROBE_ORIGIN = 'http://safe-next.invalid';

/**
 * Sanitise the `next` query parameter used for post-login redirects.
 * Only same-origin paths are allowed (open-redirect guard); auth pages are
 * refused so a login never redirects back to a login.
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  // Backslashes and control characters are normalised by browsers into other
  // characters ('/\\evil.com' becomes '//evil.com'), so refuse them outright.
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return '/';

  let url: URL;
  try {
    url = new URL(raw, PROBE_ORIGIN);
  } catch {
    return '/';
  }
  if (url.origin !== PROBE_ORIGIN) return '/';

  const path = url.pathname.toLowerCase();
  if (AUTH_PAGES.some((page) => path === page || path.startsWith(`${page}/`))) return '/';

  return raw;
}
