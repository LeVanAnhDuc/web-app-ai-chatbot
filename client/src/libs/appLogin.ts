const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Leaves for the login page of an app. The address comes from outside, so only `https:` is
 * followed (`http:` on this machine, for tests). False when it is refused.
 */
export function goToAppLogin(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  const local = url.protocol === 'http:' && LOOPBACK.includes(url.hostname);
  if (url.protocol !== 'https:' && !local) return false;
  window.location.assign(address);
  return true;
}
