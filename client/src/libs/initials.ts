/**
 * Two letters for the avatar: the first letters of the first two parts of the address before
 * "@", or the first two characters when it has one part.
 */
export function emailInitials(email: string): string {
  const local = email.split('@')[0];
  const parts = local.split(/[._+-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? local).slice(0, 2);
  return letters.toUpperCase();
}
