'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Tabs } from 'radix-ui';
import { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { replaceUrl } from '@/hooks/useLeaveGuard';
import { cn } from '@/libs/utils';
import { LimitsForm } from './mains/LimitsForm';
import { ProviderCards } from './mains/ProviderCards';
import { UsersTable } from './mains/UsersTable';

const tabClass =
  'text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-primary focus-visible:outline-ring -mb-px h-11 cursor-pointer rounded-t-sm border-b-2 border-transparent px-3.5 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2';

/** The first one is the default, at `/admin` without `?tab`. */
const TABS = [
  { id: 'providers', label: 'tabProviders', Panel: ProviderCards },
  { id: 'limits', label: 'tabLimits', Panel: LimitsForm },
  { id: 'users', label: 'tabUsers', Panel: UsersTable },
] as const;

/**
 * On a phone held sideways the accounts give up the title (the top bar has it) and most of the
 * spacing, so that the pager stays in view.
 */
const SHORT = {
  page: '[@media(max-height:500px)]:pt-1! [@media(max-height:500px)]:pb-1!',
  title: '[@media(max-height:500px)]:sr-only',
  tabs: '[@media(max-height:500px)]:mt-0! [@media(max-height:500px)]:mb-2!',
};

/** `/admin`: the providers' quotas; `?tab=limits` the default limits, `?tab=users` the accounts. */
export function AdminView() {
  const t = useTranslations('admin');
  const topBarSlot = useContext(TopBarSlotContext);
  const param = useSearchParams().get('tab');
  const tab = (TABS.find((item) => item.id === param) ?? TABS[0]).id;
  // A tab is loaded when first opened, then stays mounted so unsaved numbers survive.
  const [opened, setOpened] = useState<string[]>([tab]);
  if (!opened.includes(tab)) setOpened([...opened, tab]);
  // The accounts fill the height of the pane, where only their table scrolls. All they have to
  // keep is in the URL, which another tab does not carry: they are only there while shown.
  const fill = tab === 'users';
  const mounted = (id: string) => (id === 'users' ? fill : opened.includes(id));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{t('title')}</span>,
          topBarSlot,
        )}
      <div
        className={cn(
          'mx-auto max-w-[760px] px-4 pt-5 min-[700px]:px-6 min-[700px]:pt-8',
          fill ? `flex h-full flex-col pb-3 ${SHORT.page}` : 'pb-12',
        )}
      >
        <h1 className={cn('text-lg font-semibold', fill && SHORT.title)}>{t('title')}</h1>
        <Tabs.Root
          className={cn(fill && 'flex min-h-0 flex-1 flex-col')}
          value={tab}
          // Not a navigation: useSearchParams follows the native call and nothing remounts.
          onValueChange={(next) =>
            replaceUrl(next === TABS[0].id ? '/admin' : `/admin?tab=${next}`)
          }
        >
          <Tabs.List
            aria-label={t('title')}
            className={cn(
              'border-border mt-4 mb-5 flex shrink-0 gap-1 border-b',
              fill && SHORT.tabs,
            )}
          >
            {TABS.map(({ id, label }) => (
              <Tabs.Trigger key={id} value={id} className={tabClass}>
                {t(label)}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {TABS.map(({ id, Panel }) => (
            <Tabs.Content
              key={id}
              value={id}
              forceMount={mounted(id) || undefined}
              hidden={tab !== id}
              tabIndex={-1}
              className={cn(id === 'users' && 'flex min-h-0 flex-1 flex-col')}
            >
              {mounted(id) && <Panel />}
            </Tabs.Content>
          ))}
        </Tabs.Root>
      </div>
    </div>
  );
}
