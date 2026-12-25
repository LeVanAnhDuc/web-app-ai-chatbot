import { Folder, LayoutGrid, Search, SquarePen } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, useState } from 'react';
import type { PublicUser } from '@ai-chatbot/shared';
import { BrandMark } from '@/components/BrandMark';
import { startNewChatOnClick } from '@/hooks/useNewChat';
import { useOpenProject } from '@/hooks/useOpenProject';
import { opensElsewhere } from '@/libs/opensElsewhere';
import { cn } from '@/libs/utils';
import { AccountMenu } from '../../components/AccountMenu';
import { ConversationList } from '../../components/ConversationList';
import { SearchDialog } from '../SearchDialog';

// A row, not a button: no background or border (MASTER §Sidebar).
const rowClass =
  'hover:bg-ghost-hover focus-visible:outline-ring mx-2 flex h-11 shrink-0 items-center gap-2.5 rounded-sm px-3 text-sm font-medium focus-visible:outline-2';

/**
 * Shared by the fixed desktop sidebar and the mobile drawer: the "new chat" and search
 * rows, the projects, the apps, the conversation history, and the account menu.
 */
export function Sidebar({
  user,
  onNavigate,
}: {
  user: PublicUser;
  /** Something was opened; `message` when it is a single message, which then takes the focus. */
  onNavigate?: (opened?: { message: boolean }) => void;
}) {
  const t = useTranslations('app');
  const tSearch = useTranslations('search');
  const tProjects = useTranslations('projects');
  const tPlugins = useTranslations('plugins');
  const pathname = usePathname();
  const onNewChat = pathname === '/';
  const inProjectChat = useOpenProject() !== null;
  const inProjects = inProjectChat || pathname === '/projects' || pathname.startsWith('/projects/');
  const inPlugins = pathname === '/plugins' || pathname.startsWith('/plugins/');
  const [searching, setSearching] = useState(false);
  const searchRow = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pt-3">
        <BrandMark />
      </div>
      <nav aria-label={t('historyTitle')} className="flex min-h-0 flex-1 flex-col gap-1 pt-3">
        {/* The selected row only on `/`, the new-chat view. */}
        <Link
          href="/"
          onClick={(e) => {
            startNewChatOnClick(e);
            if (!opensElsewhere(e)) onNavigate?.();
          }}
          aria-current={onNewChat ? 'page' : undefined}
          data-new-chat=""
          className={cn(rowClass, onNewChat && 'bg-primary-tint')}
        >
          <SquarePen aria-hidden="true" className="size-4" />
          {t('newChat')}
        </Link>
        <button
          ref={searchRow}
          type="button"
          aria-haspopup="dialog"
          onClick={() => setSearching(true)}
          className={rowClass}
        >
          <Search aria-hidden="true" className="size-4" />
          {tSearch('open')}
        </button>
        <Link
          href="/projects"
          onClick={(e) => {
            if (!opensElsewhere(e)) onNavigate?.();
          }}
          aria-current={inProjects ? 'page' : undefined}
          className={cn(rowClass, inProjects && 'bg-primary-tint')}
        >
          <Folder aria-hidden="true" className="size-4" />
          {tProjects('title')}
        </Link>
        <Link
          href="/plugins"
          onClick={(e) => {
            if (!opensElsewhere(e)) onNavigate?.();
          }}
          aria-current={inPlugins ? 'page' : undefined}
          className={cn(rowClass, inPlugins && 'bg-primary-tint')}
        >
          <LayoutGrid aria-hidden="true" className="size-4" />
          {tPlugins('title')}
        </Link>
        <SearchDialog
          open={searching}
          onOpenChange={setSearching}
          onNavigate={onNavigate}
          returnFocusRef={searchRow}
        />
        {/* The scrollbar (6px) and 2px of padding fill the 8px beside the rows. */}
        <div className="scrollbar-edge min-h-0 flex-1 overflow-y-auto pr-0.5 pb-2 pl-2">
          <ConversationList onNavigate={() => onNavigate?.()} />
        </div>
      </nav>
      <AccountMenu user={user} onNavigate={() => onNavigate?.()} />
    </div>
  );
}
