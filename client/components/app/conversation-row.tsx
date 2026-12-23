'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { ConversationSummary } from '@ai-chatbot/shared';
import { useRenameConversation } from '@/lib/conversation-actions';
import { cn } from '@/lib/utils';
import { ConversationMenu } from './conversation-menu';
import { DeleteConversationDialog } from './delete-conversation-dialog';
import { RenameInput } from './rename-input';

/** A 44px row. The wrapper is `relative group`: the ⋯ menu sits over the link's right padding. */
export function ConversationRow({
  item,
  active,
  onNavigate,
}: {
  item: ConversationSummary;
  active: boolean;
  onNavigate?: () => void;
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

  // The row is gone after a delete: focus goes to "Cuộc chat mới" of the same sidebar. After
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
    <li ref={li} className="group relative">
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
            )}
          >
            <span className="truncate">{item.title}</span>
          </Link>
          <ConversationMenu
            active={active}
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
          const next = li.current
            ?.closest('nav')
            ?.querySelector<HTMLElement>('a[data-new-chat]') ?? null;
          afterDelete.current = next;
          // The row unmounts with the cache update; do not rely on the dialog's close hook.
          setTimeout(() => next?.focus(), 0);
        }}
        onCloseAutoFocus={closeFocus}
      />
    </li>
  );
}
