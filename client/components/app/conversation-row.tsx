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

  function endRename() {
    refocus.current = true;
    setRenaming(false);
  }

  return (
    <li className="group relative">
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
              'hover:bg-ghost-hover focus-visible:outline-ring flex h-11 items-center rounded-sm pr-11 pl-3 text-sm focus-visible:outline-2',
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
      <DeleteConversationDialog conversation={item} open={deleting} onOpenChange={setDeleting} />
    </li>
  );
}
