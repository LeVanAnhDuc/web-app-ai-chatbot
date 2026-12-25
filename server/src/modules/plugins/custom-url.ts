const URL_MAX = 2_000;

/**
 * The address of an app as the user pasted it, normalised: two that are equal lead
 * to the same app. Null for anything but https, and for one that holds a login or a
 * fragment. Whether it is internal is not said here (docs/specs/plugins/design.md §7).
 */
export function parseCustomUrl(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length > URL_MAX) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  const { protocol, username, password, href } = url;
  if (protocol !== 'https:' || username || password) return null;
  // Escaping makes it longer, and an empty fragment is only seen here.
  return href.length > URL_MAX || href.includes('#') ? null : href;
}
