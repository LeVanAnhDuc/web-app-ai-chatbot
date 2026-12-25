'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, type ReactNode } from 'react';
import type { PublicUser } from '@ai-chatbot/shared';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { isRenameActive } from '@/libs/renameActive';
import { QueryProvider } from '@/contexts/QueryProvider';
import { Sidebar } from './mains/Sidebar';
import { TopBar } from './mains/TopBar';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';

export function AppShell({ user, children }: { user: PublicUser; children: ReactNode }) {
  const t = useTranslations('app');
  const [open, setOpen] = useState(false);
  // The page focuses the message it opens; the closing drawer must not take the focus back.
  const openedMessage = useRef(false);
  const [topBarSlot, setTopBarSlot] = useState<HTMLElement | null>(null);
  return (
    <QueryProvider>
      <Sheet open={open} onOpenChange={setOpen}>
        <div className="flex min-h-dvh">
          <aside className="bg-background border-border fixed inset-y-0 left-0 hidden w-[var(--sidebar-width)] border-r lg:block">
            <Sidebar user={user} />
          </aside>
          <div className="flex h-dvh min-w-0 flex-1 flex-col lg:pl-[var(--sidebar-width)]">
            <TopBar slotRef={setTopBarSlot} />
            <TopBarSlotContext.Provider value={topBarSlot}>
              <main className="flex min-h-0 flex-1 flex-col">{children}</main>
            </TopBarSlotContext.Provider>
          </div>
        </div>
        <SheetContent
          side="left"
          closeLabel={t('closeHistory')}
          className="w-[300px] gap-0 p-0"
          onOpenAutoFocus={() => {
            openedMessage.current = false;
          }}
          onCloseAutoFocus={(e) => {
            if (openedMessage.current) e.preventDefault();
          }}
          // Esc in an open rename input only cancels the rename; the drawer stays.
          onEscapeKeyDown={(e) => {
            if (isRenameActive()) e.preventDefault();
          }}
        >
          <SheetTitle className="sr-only">{t('historyTitle')}</SheetTitle>
          <SheetDescription className="sr-only">{t('historyTitle')}</SheetDescription>
          <Sidebar
            user={user}
            onNavigate={(opened) => {
              openedMessage.current = opened?.message ?? false;
              setOpen(false);
            }}
          />
        </SheetContent>
      </Sheet>
      <Toaster containerAriaLabel={t('notifications')} />
    </QueryProvider>
  );
}
