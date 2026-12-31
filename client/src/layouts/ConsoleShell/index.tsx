'use client';

import {
  ArrowLeft,
  Boxes,
  ChartColumn,
  Files,
  Gauge,
  Menu,
  MessageSquareText,
  Palette,
  SlashSquare,
  ToggleRight,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import type { PublicUser } from '@ai-chatbot/shared';
import { AccountMenu } from '@/components/AccountMenu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { pushUrl } from '@/hooks/useLeaveGuard';
import { opensElsewhere } from '@/libs/opensElsewhere';
import { cn } from '@/libs/utils';

interface Section {
  /** `?tab=`; the first one of an area is its bare address. */
  tab: string;
  label: string;
  Icon: LucideIcon;
}

const AREAS = {
  admin: {
    title: 'admin.title',
    sections: [
      { tab: 'overview', label: 'admin.tabOverview', Icon: ChartColumn },
      { tab: 'providers', label: 'admin.tabProviders', Icon: Boxes },
      { tab: 'models', label: 'admin.tabModels', Icon: ToggleRight },
      { tab: 'limits', label: 'admin.tabLimits', Icon: Gauge },
      { tab: 'users', label: 'admin.tabUsers', Icon: Users },
    ],
  },
  settings: {
    title: 'settings.title',
    sections: [
      { tab: 'appearance', label: 'settings.tabAppearance', Icon: Palette },
      { tab: 'instructions', label: 'settings.tabInstructions', Icon: MessageSquareText },
      { tab: 'skills', label: 'settings.tabSkills', Icon: SlashSquare },
      { tab: 'files', label: 'files.title', Icon: Files },
      { tab: 'usage', label: 'usage.title', Icon: ChartColumn },
    ],
  },
} satisfies Record<string, { title: string; sections: Section[] }>;

type Area = keyof typeof AREAS;

const ROW =
  'hover:bg-ghost-hover focus-visible:outline-ring flex h-11 shrink-0 items-center gap-2.5 rounded-sm px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2';

/** The section on screen. A page below `/admin` belongs to the accounts. */
function useSection(area: Area): Section {
  const tab = useSearchParams().get('tab');
  const inside = usePathname() !== `/${area}`;
  const sections: Section[] = AREAS[area].sections;
  return sections.find((s) => s.tab === (inside ? 'users' : tab)) ?? sections[0]!;
}

function Nav({
  area,
  user,
  onNavigate,
}: {
  area: Area;
  user: PublicUser;
  onNavigate?: () => void;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  const current = useSection(area);
  const { title, sections } = AREAS[area];
  return (
    <div className="flex h-full flex-col">
      <div className="px-2 pt-3">
        <Link
          href="/"
          onClick={(e) => {
            if (!opensElsewhere(e)) onNavigate?.();
          }}
          className={ROW}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('app.backToChat')}
        </Link>
      </div>
      <p className="px-5 pt-5 pb-2 text-lg font-semibold">{t(title)}</p>
      <nav
        aria-label={t(title)}
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-2"
      >
        {sections.map(({ tab, label, Icon }, i) => {
          const href = i === 0 ? `/${area}` : `/${area}?tab=${tab}`;
          const isCurrent = tab === current.tab;
          return (
            <Link
              key={tab}
              href={href}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={(e) => {
                if (opensElsewhere(e)) return;
                onNavigate?.();
                if (pathname !== `/${area}`) return;
                // Not a navigation: useSearchParams follows the native call and nothing
                // remounts, so what was typed in another section stays.
                e.preventDefault();
                if (!isCurrent) pushUrl(href);
              }}
              className={cn(ROW, isCurrent && 'bg-primary-tint')}
            >
              <Icon aria-hidden="true" className="size-4" />
              {t(label)}
            </Link>
          );
        })}
      </nav>
      <AccountMenu user={user} onNavigate={onNavigate} />
    </div>
  );
}

/** The admin area and the settings: their sections at the left, the rest for the content. */
export function ConsoleShell({
  area,
  user,
  children,
}: {
  area: Area;
  user: PublicUser;
  children: ReactNode;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const { label } = useSection(area);
  const title = t(AREAS[area].title);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div className="flex min-h-dvh">
        <aside className="bg-background border-border fixed inset-y-0 left-0 hidden w-[var(--sidebar-width)] border-r lg:block">
          <Nav area={area} user={user} />
        </aside>
        <div className="flex h-dvh min-w-0 flex-1 flex-col lg:pl-[var(--sidebar-width)]">
          <header className="border-border bg-background flex h-14 shrink-0 items-center gap-1 border-b px-2 lg:hidden">
            <SheetTrigger asChild>
              <button
                type="button"
                aria-label={t('app.openMenu')}
                className="hover:bg-accent focus-visible:outline-ring inline-flex size-11 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2"
              >
                <Menu aria-hidden="true" className="size-5" />
              </button>
            </SheetTrigger>
            <p className="min-w-0 flex-1 truncate px-1.5 text-sm font-medium">
              {title}
              <span className="text-muted-foreground font-normal"> / {t(label)}</span>
            </p>
            <Link
              href="/"
              aria-label={t('app.backToChat')}
              className="hover:bg-accent focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2"
            >
              <ArrowLeft aria-hidden="true" className="size-5" />
            </Link>
          </header>
          <main className="flex min-h-0 flex-1 flex-col">{children}</main>
        </div>
      </div>
      <SheetContent side="left" closeLabel={t('app.closeMenu')} className="w-[300px] gap-0 p-0">
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <SheetDescription className="sr-only">{title}</SheetDescription>
        <Nav area={area} user={user} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
