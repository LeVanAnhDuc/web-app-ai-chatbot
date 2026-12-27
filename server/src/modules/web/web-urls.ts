const isWebUrl = (url: string) => /^https?:\/\/[^\s/]/i.test(url);

/** The same for two spellings of one address; null for what is no web address. */
export function webUrlKey(url: string): string | null {
  if (!isWebUrl(url)) return null;
  try {
    const { host, pathname, search, username, password } = new URL(url);
    if (username || password) return null;
    return host.replace(/^www\./, '') + pathname.replace(/\/+$/, '') + search;
  } catch {
    return null;
  }
}

/** The addresses somebody typed, also without `https://`. */
export function typedWebUrls(text: string): string[] {
  const found = text.match(
    /(?:https?:\/\/[^\s<>"'`]+|(?<![\p{L}\p{N}@./-])[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,8}(?:\/[^\s<>"'`]*)?)/giu,
  );
  return (found ?? []).map((typed) => {
    const url = typed.replace(/[.,;:!?)\]}*_]+$/, '');
    return isWebUrl(url) ? url : `https://${url}`;
  });
}
