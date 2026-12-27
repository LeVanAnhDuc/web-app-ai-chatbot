/** The address of a link. Only in the browser: it starts with where the app is open. */
export const shareUrl = (token: string) => `${window.location.origin}/s/${token}`;
