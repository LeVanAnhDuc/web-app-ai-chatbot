/**
 * Conversations this tab has written to. Next reuses a page as it was first loaded on
 * browser back/forward, however old it is (`staleTimes` does not apply there), so opening
 * one of these again has to check what is stored.
 */
const changed = new Set<string>();

export function markChanged(id: string): void {
  changed.add(id);
}

export function wasChangedHere(id: string): boolean {
  return changed.has(id);
}
