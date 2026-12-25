'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { InstalledPlugin } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { useAppLogin } from '@/hooks/useAppLogin';
import { usePluginActions } from '@/hooks/usePlugins';
import { cn } from '@/libs/utils';

/** Logs in again to an app that lost its connection: the browser leaves for its login page. */
export function ReconnectPluginButton({
  plugin,
  className,
}: {
  plugin: InstalledPlugin;
  className?: string;
}) {
  const t = useTranslations('plugins');
  const { connect } = usePluginActions();
  const { busy, start } = useAppLogin();
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={t(busy ? 'openingLoginOf' : 'reconnectOf', { name: plugin.name })}
      // Not `disabled`: that would drop the focus while it runs.
      aria-disabled={busy}
      className={cn(
        'text-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-40',
        className,
      )}
      onClick={() => void start(() => connect(plugin.id))}
    >
      {busy && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
      {t(busy ? 'opening' : 'reconnect')}
    </Button>
  );
}
