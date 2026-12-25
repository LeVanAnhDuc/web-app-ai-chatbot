'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { ConversationSummary } from '@ai-chatbot/shared';
import { useRenameConversation } from '@/hooks/useConversationActions';
import { cn } from '@/libs/utils';
import { ConversationMenu } from './components/ConversationMenu';
import { DeleteConversationDialog } from './components/DeleteConversationDialog';
import { RenameInput } from './components/RenameInput';

/**
 * A 44px row, or with `day` the wider one of a project page, which has room for the date and
 * the menu. The wrapper is `relative group`: the ⋯ menu sits over the link's right
 * padding.
 */
export function ConversationRow({
  item,
  active,
  onNavigate,
  day,
  onDeleted,
}: {
  item: ConversationSummary;
  active: boolean;
  onNavigate?: () => void;
  day?: string;
  onDeleted?: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const rename = useRenameConversation(item);
  const link = useRef<HTMLAnchorElement>(null);
  // After an edit the input is gone: hand focus back to the row instead of dropping it on <body>.
  const refocus = useRef(false);
  useEffect(() => {
    if (!renaming && refocus.current) {
      refocus.current = false;
      link.current?.focus();
    }
  }, [renaming]);

  // The row is gone after a delete: focus goes to "Cuộc chat mới" of the same sidebar, or to
  // the heading of the project's list. After
  // Cancel it returns to the row's ⋯ button.
  const li = useRef<HTMLLIElement>(null);
  const afterDelete = useRef<HTMLElement | null>(null);
  function closeFocus(event: Event) {
    event.preventDefault();
    const target =
      afterDelete.current ??
      li.current?.querySelector<HTMLElement>('[data-slot="dropdown-menu-trigger"]');
    target?.focus();
  }

  function endRename() {
    refocus.current = true;
    setRenaming(false);
  }

  return (
    <li ref={li} className={cn('group relative', day && 'border-border border-b py-1')}>
      {renaming ? (
        <RenameInput
          initial={item.title}
          onSubmit={(title) => {
            endRename();
            void rename(title);
          }}
          onCancel={endRename}
        />
      ) : (
        <>
          <Link
            ref={link}
            href={`/c/${item.id}`}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'hover:bg-ghost-hover focus-visible:outline-ring flex h-11 items-center rounded-sm pr-11 pl-3 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2',
              active && 'bg-primary-tint font-medium',
              day && 'gap-3 font-medium',
            )}
          >
            <span className={cn('truncate', day && 'flex-1')}>{item.title}</span>
            {day && (
              <span className="text-muted-foreground shrink-0 text-xs font-normal">{day}</span>
            )}
          </Link>
          <ConversationMenu
            active={active || day !== undefined}
            className={day && 'top-1'}
            onRename={() => setRenaming(true)}
            onDelete={() => setDeleting(true)}
          />
        </>
      )}
      <DeleteConversationDialog
        conversation={item}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={() => {
          const next =
            li.current
              ?.closest('nav, [data-conversations]')
              ?.querySelector<HTMLElement>('a[data-new-chat], [data-after-delete]') ?? null;
          afterDelete.current = next;
          // The row unmounts with the cache update; do not rely on the dialog's close hook.
          setTimeout(() => next?.focus(), 0);
          onDeleted?.();
        }}
        onCloseAutoFocus={closeFocus}
      />
    </li>
  );
}
