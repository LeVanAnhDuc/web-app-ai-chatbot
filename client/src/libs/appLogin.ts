const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/**
 * The login page of an app. The address comes from outside, so only `https:` is followed;
 * outside production also `http:` on this machine, for local tests. Null when it is refused.
 */
function parseLogin(address: string): URL | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const local =
    process.env.NODE_ENV !== 'production' &&
    url.protocol === 'http:' &&
    LOOPBACK.includes(url.hostname);
  return url.protocol === 'https:' || local ? url : null;
}

/** Where `goToAppLogin` would lead, to show before it does; null when it would refuse. */
export const loginDomain = (address: string): string | null => parseLogin(address)?.host ?? null;

/** Leaves for the login page of an app. False when the address is refused. */
export function goToAppLogin(address: string): boolean {
  const url = parseLogin(address);
  if (url === null) return false;
  // Not the address as it is written: `https:a.example` would be read as a path of this page.
  window.location.assign(url.href);
  return true;
}
