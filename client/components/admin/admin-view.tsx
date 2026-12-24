'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Tabs } from 'radix-ui';
import { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { TopBarSlotContext } from '@/components/app/top-bar-slot';
import { replaceUrl } from '@/lib/use-leave-guard';
import { LimitsForm } from './limits-form';
import { ProviderCards } from './provider-cards';

const tabClass =
  'text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-primary focus-visible:outline-ring -mb-px h-11 cursor-pointer rounded-t-sm border-b-2 border-transparent px-3.5 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2';

/** The first one is the default, at `/admin` without `?tab`. */
const TABS = [
  { id: 'providers', label: 'tabProviders', Panel: ProviderCards },
  { id: 'limits', label: 'tabLimits', Panel: LimitsForm },
] as const;

/** `/admin`: the providers' quotas, and the default limits under `?tab=limits`. */
export function AdminView() {
  const t = useTranslations('admin');
  const topBarSlot = useContext(TopBarSlotContext);
  const param = useSearchParams().get('tab');
  const tab = (TABS.find((item) => item.id === param) ?? TABS[0]).id;
  // A tab is loaded when first opened, then stays mounted so unsaved numbers survive.
  const [opened, setOpened] = useState<string[]>([tab]);
  if (!opened.includes(tab)) setOpened([...opened, tab]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{t('title')}</span>,
          topBarSlot,
        )}
      <div className="mx-auto max-w-[760px] px-4 pt-5 pb-12 min-[700px]:px-6 min-[700px]:pt-8">
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        <Tabs.Root
          value={tab}
          // Not a navigation: useSearchParams follows the native call and nothing remounts.
          onValueChange={(next) =>
            replaceUrl(next === TABS[0].id ? '/admin' : `/admin?tab=${next}`)
          }
        >
          <Tabs.List
            aria-label={t('title')}
            className="border-border mt-4 mb-5 flex gap-1 border-b"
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
              forceMount={opened.includes(id) || undefined}
              hidden={tab !== id}
              tabIndex={-1}
            >
              {opened.includes(id) && <Panel />}
            </Tabs.Content>
          ))}
        </Tabs.Root>
      </div>
    </div>
  );
}
