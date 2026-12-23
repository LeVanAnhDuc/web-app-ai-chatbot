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

export interface ComposerMenuItem {
  id: string;
  icon: LucideIcon;
  label: string;
  /** Second line: what it does, or why it is disabled. */
  hint: string;
  disabled?: boolean;
  onSelect(): void;
}

/** The composer's "+" button and its menu, opening upward. */
export function ComposerMenu({
  items,
  disabled,
  onPicked,
}: {
  items: ComposerMenuItem[];
  disabled?: boolean;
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
        side="top"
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
            disabled={disabled}
            className="py-2 font-medium"
            onSelect={() => {
              picked.current = true;
              onSelect();
            }}
          >
            <Icon aria-hidden="true" />
            <span className="min-w-0">
              {label}
              <small className="text-muted-foreground block text-xs font-normal">{hint}</small>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
