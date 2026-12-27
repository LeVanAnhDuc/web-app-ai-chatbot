'use client';

import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePackageText } from '@/hooks/usePackageText';
import Link from 'next/link';
import { useState } from 'react';
import type { CatalogPlugin } from '@ai-chatbot/shared';
import { InstallPluginButton } from '@/components/InstallPluginButton';
import { LoadState } from '@/components/LoadState';
import { PluginTile } from '@/components/PluginTile';
import { buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCatalog } from '@/hooks/usePlugins';
import { foldText } from '@/libs/foldText';
import { cn } from '@/libs/utils';

/** Every app that can be installed, with a search over names and descriptions. */
export function Catalog() {
  const t = useTranslations('plugins');
  const say = usePackageText();
  const query = useCatalog();
  const [text, setText] = useState('');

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
    return <p className="text-muted-foreground py-8 text-center text-sm">{t('emptyCatalog')}</p>;
  }

  const asked = foldText(text.trim());
  const found = query.data.filter((p) =>
    foldText(`${p.name}\n${say(p.description)}`).includes(asked),
  );
  return (
    <>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <Input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="pl-9"
        />
      </div>
      {found.length === 0 ? (
        <p role="status" className="text-muted-foreground py-8 text-center text-sm break-words">
          {t('noMatch', { query: text.trim() })}
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 min-[700px]:grid-cols-2">
          {found.map((plugin) => (
            <PluginCard key={plugin.id} plugin={plugin} />
          ))}
        </ul>
      )}
    </>
  );
}

function PluginCard({ plugin }: { plugin: CatalogPlugin }) {
  const t = useTranslations('plugins');
  const say = usePackageText();
  return (
    <li className="border-border bg-surface flex min-w-0 flex-col gap-2.5 rounded-md border p-4 text-sm">
      <div className="flex min-w-0 items-center gap-3">
        <PluginTile name={plugin.name} />
        <div className="min-w-0">
          <h2 className="truncate text-base leading-6 font-semibold">{plugin.name}</h2>
          <p className="text-muted-foreground text-xs">
            {t(plugin.auth === 'oauth' ? 'factsLogin' : 'facts', { skills: plugin.skills.length })}
          </p>
        </div>
      </div>
      <p className="text-muted-foreground min-h-10 break-words">{say(plugin.description)}</p>
      <div className="mt-auto flex items-center justify-between gap-3">
        <Link
          href={
            plugin.installedId
              ? `/plugins/${plugin.installedId}`
              : `/plugins/catalog/${encodeURIComponent(plugin.id)}`
          }
          aria-label={t('detailsOf', { name: plugin.name })}
          className={cn(buttonVariants({ variant: 'ghost' }), '-ml-4')}
        >
          {t('details')}
        </Link>
        {plugin.auth === 'oauth' && !plugin.installedId ? (
          // Where its data goes is read before the login.
          <Link
            href={`/plugins/catalog/${encodeURIComponent(plugin.id)}`}
            aria-label={t('installOf', { name: plugin.name })}
            className={buttonVariants()}
          >
            {t('install')}
          </Link>
        ) : (
          <InstallPluginButton plugin={plugin} />
        )}
      </div>
    </li>
  );
}
