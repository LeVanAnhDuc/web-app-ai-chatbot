'use client';

import { InfoIcon, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CatalogPlugin } from '@ai-chatbot/shared';
import { InstallPluginButton } from '@/components/InstallPluginButton';
import { PluginPage } from '@/components/PluginPage';
import { Button, buttonVariants } from '@/components/ui/button';
import { useAppLogin } from '@/hooks/useAppLogin';
import { useCatalog, usePluginActions } from '@/hooks/usePlugins';

/** `/plugins/catalog/<id>`: an app of the marketplace, to read about before installing it. */
export function CatalogPluginView({ id }: { id: string }) {
  const t = useTranslations('plugins');
  // The marketplace comes whole, so there is no request for a single app.
  const query = useCatalog();
  const plugin = query.data?.find((p) => p.id === id);
  const router = useRouter();
  const { install } = usePluginActions();
  const { busy, start } = useAppLogin();

  async function installAndLogIn({ id: catalogId }: CatalogPlugin) {
    const connected = await start(() => install(catalogId));
    if (connected) router.push(`/plugins/${connected.id}`);
  }

  return (
    <PluginPage
      backHref="/plugins"
      plugin={plugin}
      gone={query.data !== undefined && !plugin}
      failed={query.isError && !query.isFetching}
      onRetry={() => void query.refetch()}
      action={
        plugin &&
        // Installed as soon as the login starts, but the browser is still leaving for it.
        (plugin.auth === 'oauth' && (busy || !plugin.installedId) ? (
          <Button
            type="button"
            aria-label={t(busy ? 'openingLoginOf' : 'installAndLoginOf', { name: plugin.name })}
            // Not `disabled`: that would drop the focus while it runs.
            aria-disabled={busy}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
            onClick={() => void installAndLogIn(plugin)}
          >
            {busy && (
              <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            )}
            {t(busy ? 'openingLogin' : 'installAndLogin')}
          </Button>
        ) : (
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
        ))
      }
    >
      {plugin && (
        <div className="bg-background mt-4 flex gap-2.5 rounded-md px-4 py-3">
          <InfoIcon aria-hidden="true" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 break-words">
            {t('dataNote', { name: plugin.name })}
            {plugin.auth === 'oauth' && ` ${t('askNote')}`}
          </p>
        </div>
      )}
    </PluginPage>
  );
}
