'use client';

import { CheckIcon, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PLUGINS_MAX, type CatalogPlugin } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { usePluginActions } from '@/hooks/usePlugins';
import { ApiError } from '@/libs/api';
import { apiErrorKey } from '@/libs/errorMessage';

/** Installs an app of the marketplace; says so in its place once the account has it. */
export function InstallPluginButton({ plugin }: { plugin: CatalogPlugin }) {
  const t = useTranslations('plugins');
  const pressed = useRef(false);
  const done = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!plugin.installedId || !pressed.current) return;
    pressed.current = false;
    // The button is gone and the focus with it, unless the user has moved on.
    if (document.activeElement === document.body) done.current?.focus();
  }, [plugin.installedId]);

  if (!plugin.installedId) {
    return <InstallButton plugin={plugin} onPress={() => (pressed.current = true)} />;
  }
  return (
    <span
      ref={done}
      tabIndex={-1}
      className="text-primary inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-semibold"
    >
      <CheckIcon aria-hidden="true" className="size-4" />
      {t('installed')}
    </span>
  );
}

function InstallButton({ plugin, onPress }: { plugin: CatalogPlugin; onPress(): void }) {
  const t = useTranslations('plugins');
  const tAll = useTranslations();
  const { install } = usePluginActions();
  const [busy, setBusy] = useState(false);

  async function run() {
    if (busy) return;
    onPress();
    setBusy(true);
    try {
      // Stays busy when it is done: the loaded marketplace then takes this button away.
      await install(plugin.id);
    } catch (err) {
      setBusy(false);
      const full = err instanceof ApiError && err.body?.code === 'LIMIT_REACHED';
      toast.error(full ? t('limitReached', { max: PLUGINS_MAX }) : tAll(apiErrorKey(err)));
    }
  }

  return (
    <Button
      type="button"
      aria-label={t(busy ? 'installingOf' : 'installOf', { name: plugin.name })}
      // Not `disabled`: that would drop the focus while it runs.
      aria-disabled={busy}
      className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
      onClick={() => void run()}
    >
      {busy && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
      {t(busy ? 'installing' : 'install')}
    </Button>
  );
}
