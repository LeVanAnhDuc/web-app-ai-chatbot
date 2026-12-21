// ChatView owns `stop()` (it comes from useChat). The sidebar's delete dialog lives far from
// it, so each open ChatView registers its stop here under the conversation id; deleting the
// open, streaming conversation then stops the stream first (no late error toast).
type Stop = () => Promise<void> | void;

const stops = new Map<string, Stop>();

/** Returns the unregister function; an older unregister never removes a newer registration. */
export function registerChatStop(id: string, stop: Stop): () => void {
  stops.set(id, stop);
  return () => {
    if (stops.get(id) === stop) stops.delete(id);
  };
}

/** Stops the stream of conversation `id` if it is open here; resolves once it has stopped. */
export async function stopChat(id: string): Promise<void> {
  await stops.get(id)?.();
}
