'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import type { InstalledPlugin } from '@ai-chatbot/shared';
import { Switch } from '@/components/ui/switch';
import { usePluginActions } from '@/hooks/usePlugins';
import { apiErrorKey } from '@/libs/errorMessage';

/** Switches an installed app on or off for the whole account. */
export function PluginSwitch({
  plugin,
  className,
}: {
  plugin: InstalledPlugin;
  className?: string;
}) {
  const t = useTranslations('plugins');
  const tAll = useTranslations();
  const { setEnabled } = usePluginActions();
  const [busy, setBusy] = useState(false);

  // One change at a time: two could reach the server in either order.
  async function toggle(next: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      await setEnabled(plugin.id, next);
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Switch
      aria-label={t('enableOf', { name: plugin.name })}
      checked={plugin.enabled}
      onCheckedChange={(next) => void toggle(next)}
      className={className}
    />
  );
}
