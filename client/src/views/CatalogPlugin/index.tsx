'use client';

import { InfoIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { InstallPluginButton } from '@/components/InstallPluginButton';
import { PluginPage } from '@/components/PluginPage';
import { buttonVariants } from '@/components/ui/button';
import { useCatalog } from '@/hooks/usePlugins';

/** `/plugins/catalog/<id>`: an app of the marketplace, to read about before installing it. */
export function CatalogPluginView({ id }: { id: string }) {
  const t = useTranslations('plugins');
  // The marketplace comes whole, so there is no request for a single app.
  const query = useCatalog();
  const plugin = query.data?.find((p) => p.id === id);
  return (
    <PluginPage
      backHref="/plugins"
      plugin={plugin}
      gone={query.data !== undefined && !plugin}
      failed={query.isError && !query.isFetching}
      onRetry={() => void query.refetch()}
      action={
        plugin && (
          <div className="flex items-center gap-3">
            <InstallPluginButton plugin={plugin} />
            {plugin.installedId && (
              <Link
                href={`/plugins/${plugin.installedId}`}
                className={buttonVariants({ variant: 'outline' })}
              >
                {t('manage')}
              </Link>
            )}
          </div>
        )
      }
    >
      {plugin && (
        <div className="bg-background mt-4 flex gap-2.5 rounded-md px-4 py-3">
          <InfoIcon aria-hidden="true" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 break-words">{t('dataNote', { name: plugin.name })}</p>
        </div>
      )}
    </PluginPage>
  );
}
