'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { InstalledPlugin } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { PluginSwitch } from '@/components/PluginSwitch';
import { PluginTile } from '@/components/PluginTile';
import { ReconnectPluginButton } from '@/components/ReconnectPluginButton';
import { Tag } from '@/components/Tag';
import { useInstalledPlugins } from '@/hooks/usePlugins';
import { cn } from '@/libs/utils';

/** The account's apps: switch them on or off, or open one. */
export function InstalledPlugins() {
  const t = useTranslations('plugins');
  const query = useInstalledPlugins();

  if (query.data === undefined) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('loadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (query.data.length === 0) {
    return (
      <div className="py-8 text-center text-sm">
        <p className="font-medium">{t('emptyInstalled')}</p>
        <p className="text-muted-foreground mt-1">{t('emptyInstalledHint')}</p>
      </div>
    );
  }
  return (
    <>
      <ul className="border-border bg-surface divide-border divide-y rounded-md border">
        {query.data.map((plugin) => (
          <PluginRow key={plugin.id} plugin={plugin} />
        ))}
      </ul>
      <p className="text-muted-foreground mt-3 text-xs">{t('installedNote')}</p>
    </>
  );
}

function stateOf({ supported, auth, status, enabled }: InstalledPlugin) {
  if (!supported) return 'unsupported';
  if (status === 'needs_auth') return 'lost';
  if (auth === 'oauth') return enabled ? 'connectedOn' : 'connectedOff';
  return enabled ? 'on' : 'off';
}

function PluginRow({ plugin }: { plugin: InstalledPlugin }) {
  const t = useTranslations('plugins');
  const state = stateOf(plugin);
  return (
    <li className="hover:bg-background relative flex min-h-[60px] items-center gap-3 px-4 py-2 text-sm transition-colors duration-150 first:rounded-t-md last:rounded-b-md">
      <PluginTile name={plugin.name} />
      {/* The link covers the whole row; only the control beside it lies above it. */}
      <Link
        href={`/plugins/${plugin.id}`}
        className="focus-visible:after:outline-ring min-w-0 flex-1 outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:-outline-offset-2"
      >
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{plugin.name}</span>
          {plugin.catalogId === null && (
            <span className="shrink-0">
              <Tag>{t('custom')}</Tag>
            </span>
          )}
        </span>
        <span
          className={cn(
            'block text-xs',
            state === 'lost' ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {t(state)}
          {state !== 'lost' &&
            plugin.skills.length > 0 &&
            ` · ${t('skillCount', { count: plugin.skills.length })}`}
        </span>
      </Link>
      {state === 'lost' ? (
        <ReconnectPluginButton plugin={plugin} className="relative z-10" />
      ) : (
        plugin.supported && <PluginSwitch plugin={plugin} className="relative z-10" />
      )}
      <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
    </li>
  );
}
