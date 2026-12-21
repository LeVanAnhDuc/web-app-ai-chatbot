import Link from 'next/link';
import type { ConversationSummary } from '@ai-chatbot/shared';
import { cn } from '@/lib/utils';

/** A 44px row. The wrapper is `relative group` so the row menu (rename/delete) can sit beside the link. */
export function ConversationRow({
  item,
  active,
  onNavigate,
}: {
  item: ConversationSummary;
  active: boolean;
  onNavigate?: () => void;
}) {
  return (
    <li className="group relative">
      <Link
        href={`/c/${item.id}`}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'hover:bg-ghost-hover focus-visible:outline-ring flex h-11 items-center rounded-sm px-3 text-sm focus-visible:outline-2',
          active && 'bg-primary-tint font-medium',
        )}
      >
        <span className="truncate">{item.title}</span>
      </Link>
    </li>
  );
}
