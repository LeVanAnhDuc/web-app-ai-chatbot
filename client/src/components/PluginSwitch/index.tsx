'use client';

import { useTranslations } from 'next-intl';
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

  async function toggle(next: boolean) {
    try {
      await setEnabled(plugin.id, next);
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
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
