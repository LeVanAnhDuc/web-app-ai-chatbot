'use client';

import { PlusIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
} from '@/components/ui/dropdown-menu';
import { PluginTile } from '@/components/PluginTile';
import type { useConversationPlugins } from '@/hooks/useConversationPlugins';

export type ConversationAppsProps = Pick<
  ReturnType<typeof useConversationPlugins>,
  'plugins' | 'anyInstalled' | 'failed' | 'retry' | 'off' | 'setOff'
>;

/** The apps of one conversation, inside the "+" menu: a switch each, and the way to more. */
export function ConversationApps({
  plugins,
  anyInstalled,
  failed,
  retry,
  off,
  setOff,
}: ConversationAppsProps) {
  const t = useTranslations('plugins');
  const tChat = useTranslations('chat');
  const note = failed
    ? t('loadFailed')
    : !plugins
      ? t('loading')
      : plugins.length === 0
        ? t(anyInstalled ? 'noneUsable' : 'emptyInstalled')
        : null;
  return (
    <>
      <div role="group" aria-label={t('title')} className="min-h-0 overflow-y-auto">
        {note && <p className="text-muted-foreground px-3 py-3 text-sm">{note}</p>}
        {failed && (
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault(); // stays open
              retry();
            }}
          >
            {tChat('retry')}
          </DropdownMenuItem>
        )}
        {plugins?.map(({ id, name }) => (
          <DropdownMenuSwitchItem
            key={id}
            checked={!off.has(id)}
            onCheckedChange={(on) => setOff(id, !on)}
          >
            <PluginTile name={name} size="sm" />
            <span className="min-w-0 truncate">{name}</span>
          </DropdownMenuSwitchItem>
        ))}
      </div>
      <DropdownMenuSeparator className="shrink-0" />
      <DropdownMenuItem asChild className="shrink-0">
        <Link href="/plugins">
          <PlusIcon aria-hidden="true" />
          {t('add')}
        </Link>
      </DropdownMenuItem>
    </>
  );
}
