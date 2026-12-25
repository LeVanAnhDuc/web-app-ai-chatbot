'use client';

import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/libs/utils';

export type ComposerMenuItem = {
  id: string;
  icon: LucideIcon;
  label: string;
  /** Second line: what it does, or why it is disabled. */
  hint: string;
  disabled?: boolean;
} & (
  | { onSelect(): void; page?: undefined }
  /** Opens a second step, which takes the place of the items in the same menu. */
  | { page: { title: string; content: ReactNode }; onSelect?: undefined }
);

/** The composer's "+" button and its menu, opening upward unless the box is near the top. */
export function ComposerMenu({
  items,
  disabled,
  below = false,
  onOpenChange,
  onPicked,
}: {
  items: ComposerMenuItem[];
  disabled?: boolean;
  below?: boolean;
  onOpenChange?(open: boolean): void;
  /** After a pick, once the menu let go of the focus (dismissing gives it back to "+"). */
  onPicked(): void;
}) {
  const t = useTranslations('chat');
  const picked = useRef(false);
  // The item whose second step is open, and the one to return the focus to.
  const [pageId, setPageId] = useState<string | null>(null);
  const [cameFrom, setCameFrom] = useState<string | null>(null);
  const page = items.find((item) => item.id === pageId && !item.disabled)?.page;
  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (open) {
          picked.current = false;
          setPageId(null);
          setCameFrom(null);
        }
        onOpenChange?.(open);
      }}
    >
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
        className="shadow-pop flex max-h-(--radix-dropdown-menu-content-available-height) w-[280px] max-w-[calc(100vw-1rem)] flex-col"
        onCloseAutoFocus={(e) => {
          if (!picked.current) return;
          e.preventDefault();
          onPicked();
        }}
      >
        {page ? (
          <MenuPage
            title={page.title}
            onBack={() => {
              setCameFrom(pageId);
              setPageId(null);
            }}
          >
            {page.content}
          </MenuPage>
        ) : (
          <div role="none" className="min-h-0 overflow-y-auto">
            {items.map(({ id, icon: Icon, label, hint, disabled, onSelect }) => (
              <DropdownMenuItem
                key={id}
                ref={id === cameFrom ? focusOnce : undefined}
                // Not `disabled`: the arrow keys would skip it, and with it the reason why.
                aria-disabled={disabled || undefined}
                className={cn('py-2 font-medium', disabled && 'cursor-not-allowed')}
                onSelect={(e) => {
                  if (disabled || !onSelect) e.preventDefault(); // stays open
                  if (disabled) return;
                  if (!onSelect) {
                    setPageId(id);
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
                {!onSelect && !disabled && (
                  <ChevronRightIcon aria-hidden="true" className="ml-auto" />
                )}
              </DropdownMenuItem>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A stable ref, so that it runs when the item appears and not on every render. */
const focusOnce = (el: HTMLElement | null) => el?.focus();

function MenuPage({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack(): void;
  children: ReactNode;
}) {
  const t = useTranslations('chat');
  const back = useRef<HTMLDivElement | null>(null);
  useEffect(() => back.current?.focus(), []);
  // A row that had the focus may go (a retry, an app that is gone): the keys would do nothing.
  useEffect(() => {
    if (document.activeElement === document.body) back.current?.focus();
  });
  return (
    <>
      <DropdownMenuItem
        ref={back}
        className="shrink-0 font-medium"
        onSelect={(e) => {
          e.preventDefault(); // stays open
          onBack();
        }}
      >
        <ChevronLeftIcon aria-hidden="true" />
        <span className="min-w-0">
          <span className="sr-only">{t('menuBack')} </span>
          {title}
        </span>
      </DropdownMenuItem>
      <DropdownMenuSeparator className="shrink-0" />
      {children}
    </>
  );
}
