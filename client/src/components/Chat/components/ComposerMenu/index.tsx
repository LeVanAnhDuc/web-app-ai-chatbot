'use client';

import { PlusIcon, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/libs/utils';

export interface ComposerMenuItem {
  id: string;
  icon: LucideIcon;
  label: string;
  /** Second line: what it does, or why it is disabled. */
  hint: string;
  disabled?: boolean;
  onSelect(): void;
}

/** The composer's "+" button and its menu, opening upward unless the box is near the top. */
export function ComposerMenu({
  items,
  disabled,
  below = false,
  onPicked,
}: {
  items: ComposerMenuItem[];
  disabled?: boolean;
  below?: boolean;
  /** After a pick, once the menu let go of the focus (dismissing gives it back to "+"). */
  onPicked(): void;
}) {
  const t = useTranslations('chat');
  const picked = useRef(false);
  return (
    <DropdownMenu modal={false} onOpenChange={(open) => open && (picked.current = false)}>
      <DropdownMenuTrigger
        aria-label={t('add')}
        disabled={disabled}
        className="disabled:cursor-not-allowed disabled:opacity-40 hover:bg-accent focus-visible:outline-ring data-[state=open]:bg-accent inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-2"
      >
        <PlusIcon aria-hidden="true" className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={below ? 'bottom' : 'top'}
        align="start"
        sideOffset={14}
        className="shadow-pop w-[280px] max-w-[calc(100vw-1rem)]"
        onCloseAutoFocus={(e) => {
          if (!picked.current) return;
          e.preventDefault();
          onPicked();
        }}
      >
        {items.map(({ id, icon: Icon, label, hint, disabled, onSelect }) => (
          <DropdownMenuItem
            key={id}
            // Not `disabled`: the arrow keys would skip it, and with it the reason why.
            aria-disabled={disabled || undefined}
            className={cn('py-2 font-medium', disabled && 'cursor-not-allowed')}
            onSelect={(e) => {
              if (disabled) {
                e.preventDefault(); // stays open
                return;
              }
              picked.current = true;
              onSelect();
            }}
          >
            <Icon aria-hidden="true" className={cn(disabled && 'opacity-40')} />
            <span className="min-w-0">
              <span className={cn(disabled && 'opacity-40')}>{label}</span>
              <small className="text-muted-foreground block text-xs font-normal">{hint}</small>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
