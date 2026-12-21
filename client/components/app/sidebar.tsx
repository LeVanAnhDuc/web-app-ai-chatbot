import { SquarePen } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { PublicUser } from '@ai-chatbot/shared';
import { BrandMark } from '@/components/brand-mark';
import { startNewChat } from '@/lib/new-chat';
import { LogoutButton } from './logout-button';

/**
 * Shared by the fixed desktop sidebar and the mobile drawer. The body between the
 * "new chat" row and the footer is the slot part 3 fills with conversation history.
 */
export function Sidebar({ user, onNavigate }: { user: PublicUser; onNavigate?: () => void }) {
  const t = useTranslations('app');
  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pt-3">
        <BrandMark />
      </div>
      <nav aria-label={t('historyTitle')} className="flex min-h-0 flex-1 flex-col gap-1 px-2 pt-3">
        {/* A row, not a button: no background or border (MASTER §Sidebar). It is the
            selected row because the empty shell is the new-chat view. */}
        <Link
          href="/"
          onClick={() => {
            startNewChat();
            onNavigate?.();
          }}
          aria-current="page"
          className="bg-primary-tint hover:bg-ghost-hover focus-visible:outline-ring flex h-11 items-center gap-2.5 rounded-sm px-3 text-sm font-medium focus-visible:outline-2"
        >
          <SquarePen aria-hidden="true" className="size-4" />
          {t('newChat')}
        </Link>
        {/* Slot: conversation history (part 3). */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <p className="text-muted-foreground px-3 py-2 text-sm">{t('emptyHistory')}</p>
        </div>
      </nav>
      <div className="border-border relative flex items-center gap-2 border-t px-3 py-2">
        <span
          aria-hidden="true"
          className="bg-primary text-primary-foreground grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold"
        >
          {user.email.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm">{user.email}</span>
        <LogoutButton />
      </div>
    </div>
  );
}
