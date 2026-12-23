import type { MouseEvent } from 'react';

/**
 * True for a click that opens the link in another tab or window (or saves it): this page
 * stays, so nothing that belongs to leaving it may happen.
 */
export function opensElsewhere(e: MouseEvent): boolean {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}
