// Radix dismisses a drawer on Escape from a document-level capture listener, before the
// rename input's own key handler runs. The drawer asks this flag whether an Escape belongs
// to an open rename (it should only cancel the rename, not close the drawer).
let active = 0;

/** Marks a rename input as open; returns the function that marks it closed. */
export function beginRename(): () => void {
  active += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    active -= 1;
  };
}

export function isRenameActive(): boolean {
  return active > 0;
}
