/**
 * One in-flight stream per conversation (spec 5.3). In memory on purpose:
 * the server is a single process (design 5.3), so a Set is the whole lock.
 */
export class ConversationLock {
  private readonly held = new Set<string>();

  /** true when the caller now owns the conversation; false when it is already streaming. */
  tryAcquire(id: string): boolean {
    if (this.held.has(id)) return false;
    this.held.add(id);
    return true;
  }

  release(id: string): void {
    this.held.delete(id);
  }
}
