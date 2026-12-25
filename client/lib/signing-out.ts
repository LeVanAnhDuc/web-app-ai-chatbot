import type { QueryClient } from '@tanstack/react-query';

// Clients whose session ended (the logout POST succeeded). Keyed by client, not a global
// flag: the next login mounts a fresh QueryClient and so starts with the flag off.
const signingOut = new WeakSet<QueryClient>();

/** After the logout POST succeeded: no more list refetches, they would carry a dead session. */
export function markSigningOut(qc: QueryClient): void {
  signingOut.add(qc);
}

/** True once this client's session ended; list refetches must stop. */
export function isSigningOut(qc: QueryClient): boolean {
  return signingOut.has(qc);
}
