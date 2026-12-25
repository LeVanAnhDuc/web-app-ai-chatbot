'use client';

import { LinkIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Tabs } from 'radix-ui';
import { useContext } from 'react';
import { createPortal } from 'react-dom';
import { AddPluginDialog } from '@/components/AddPluginDialog';
import { Button } from '@/components/ui/button';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { useDialog } from '@/hooks/useDialog';
import { replaceUrl } from '@/hooks/useLeaveGuard';
import { useInstalledPlugins } from '@/hooks/usePlugins';
import { Catalog } from './mains/Catalog';
import { InstalledPlugins } from './mains/InstalledPlugins';

const tabClass =
  'text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-primary focus-visible:outline-ring -mb-px h-11 rounded-t-sm border-b-2 border-transparent px-3.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2';

/** `/plugins`: the marketplace; the account's own apps under `?tab=installed`. */
export function PluginsView() {
  const t = useTranslations('plugins');
  const topBarSlot = useContext(TopBarSlotContext);
  const tab = useSearchParams().get('tab') === 'installed' ? 'installed' : 'explore';
  const dialog = useDialog();
  const count = useInstalledPlugins().data?.length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{t('title')}</span>,
          topBarSlot,
        )}
      <div className="mx-auto max-w-[760px] px-4 pt-5 pb-12 min-[700px]:px-6 min-[700px]:pt-8">
        <div className="flex flex-col items-start gap-3 min-[700px]:flex-row min-[700px]:justify-between">
          <div>
            <h1 className="text-lg font-semibold">{t('title')}</h1>
            <p className="text-muted-foreground mt-1 max-w-[62ch] text-sm">{t('lead')}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={(e) => dialog.open('open', e.currentTarget)}
          >
            <LinkIcon aria-hidden="true" />
            {t('addByAddress')}
          </Button>
        </div>
        <Tabs.Root
          value={tab}
          // Not a navigation: useSearchParams follows the native call and nothing remounts.
          onValueChange={(next) =>
            replaceUrl(next === 'installed' ? '/plugins?tab=installed' : '/plugins')
          }
        >
          <Tabs.List
            aria-label={t('title')}
            className="border-border mt-4 mb-5 flex gap-1 border-b"
          >
            <Tabs.Trigger value="explore" className={tabClass}>
              {t('tabExplore')}
            </Tabs.Trigger>
            <Tabs.Trigger value="installed" className={tabClass}>
              {count === undefined ? t('tabInstalled') : t('tabInstalledCount', { count })}
            </Tabs.Trigger>
          </Tabs.List>
          {/* Stays mounted: the search and a running install survive a look at the other tab. */}
          <Tabs.Content value="explore" forceMount hidden={tab !== 'explore'} tabIndex={-1}>
            <Catalog />
          </Tabs.Content>
          <Tabs.Content value="installed" tabIndex={-1}>
            <InstalledPlugins />
          </Tabs.Content>
        </Tabs.Root>
      </div>
      {dialog.shown && <AddPluginDialog onClose={dialog.close} />}
    </div>
  );
}
