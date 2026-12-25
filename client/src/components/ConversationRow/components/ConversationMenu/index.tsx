'use client';

import { Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/libs/utils';

/**
 * The row's ⋯ menu. Opens below the button, left edge aligned, extending right over the chat
 * (Radix flips or slides it only when there is no room). The button shows on row hover, on
 * focus, while the menu is open and for the open conversation; always on touch screens.
 */
export function ConversationMenu({
  onRename,
  onDelete,
  active = false,
  className,
}: {
  onRename: () => void;
  onDelete: () => void;
  /** Always shown, not only on hover. */
  active?: boolean;
  className?: string;
}) {
  const t = useTranslations('app');
  return (
    // Not modal: a modal menu and the confirm dialog opened from its item both set and later
    // restore `pointer-events` on <body>, and they race, which can leave the page unclickable.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={t('rowMenu')}
        className={cn(
          'text-muted-foreground hover:bg-accent focus-visible:outline-ring absolute top-0 right-0 inline-flex size-11 items-center justify-center rounded-sm opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100',
          active && 'opacity-100',
          className,
        )}
      >
        <Ellipsis aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="start">
        <DropdownMenuItem onSelect={onRename}>
          <Pencil aria-hidden="true" />
          {t('rename')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 aria-hidden="true" className="text-destructive" />
          {t('delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
