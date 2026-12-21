import type { ConversationSummary } from '@ai-chatbot/shared';

export type DayGroup = 'today' | 'last7' | 'older';

const ORDER: DayGroup[] = ['today', 'last7', 'older'];

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Buckets by the browser's local calendar day (not by 24h windows): "today" is since local
 * midnight, "last7" reaches back to local midnight seven days before that. Keeps the
 * incoming order inside a group; empty groups are omitted.
 */
export function groupByDay(
  items: ConversationSummary[],
  now: Date,
): { group: DayGroup; items: ConversationSummary[] }[] {
  const today = startOfLocalDay(now).getTime();
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).getTime();
  const buckets: Record<DayGroup, ConversationSummary[]> = { today: [], last7: [], older: [] };
  for (const item of items) {
    const at = new Date(item.lastMessageAt).getTime();
    const group: DayGroup = at >= today ? 'today' : at >= weekStart ? 'last7' : 'older';
    buckets[group].push(item);
  }
  return ORDER.filter((group) => buckets[group].length > 0).map((group) => ({
    group,
    items: buckets[group],
  }));
}
