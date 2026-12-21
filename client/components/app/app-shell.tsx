'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import type { PublicUser } from '@ai-chatbot/shared';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';

export function AppShell({ user, children }: { user: PublicUser; children: ReactNode }) {
  const t = useTranslations('app');
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div className="flex min-h-dvh">
        <aside className="bg-background border-border fixed inset-y-0 left-0 hidden w-[var(--sidebar-width)] border-r lg:block">
          <Sidebar user={user} />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col lg:pl-[var(--sidebar-width)]">
          <TopBar />
          <main className="flex min-h-0 flex-1 flex-col">{children}</main>
        </div>
      </div>
      <SheetContent side="left" closeLabel={t('closeHistory')} className="w-[300px] gap-0 p-0">
        <SheetTitle className="sr-only">{t('historyTitle')}</SheetTitle>
        <SheetDescription className="sr-only">{t('historyTitle')}</SheetDescription>
        <Sidebar user={user} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
