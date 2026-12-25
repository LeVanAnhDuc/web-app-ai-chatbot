const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Leaves for the login page of an app. The address comes from outside, so only `https:` is
 * followed; outside production also `http:` on this machine, for local tests. False when it is
 * refused.
 */
export function goToAppLogin(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  const local =
    process.env.NODE_ENV !== 'production' &&
    url.protocol === 'http:' &&
    LOOPBACK.includes(url.hostname);
  if (url.protocol !== 'https:' && !local) return false;
  window.location.assign(address);
  return true;
}
