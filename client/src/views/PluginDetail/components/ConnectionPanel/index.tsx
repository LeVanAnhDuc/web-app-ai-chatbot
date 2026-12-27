'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef } from 'react';
import type { InstalledPlugin } from '@ai-chatbot/shared';
import { ReconnectPluginButton } from '@/components/ReconnectPluginButton';
import { Button } from '@/components/ui/button';
import { useFormats } from '@/hooks/useFormats';
import { useDialog } from '@/hooks/useDialog';
import { cn } from '@/libs/utils';
import { DisconnectDialog } from '../DisconnectDialog';

/** Whether the user is logged in to the app, and the way to change that. */
export function ConnectionPanel({ plugin }: { plugin: InstalledPlugin }) {
  const t = useTranslations('plugins');
  const { formatDate } = useFormats();
  const dialog = useDialog();
  const panel = useRef<HTMLDivElement>(null);
  const statusId = useId();
  const lost = plugin.status === 'needs_auth';
  const detail = lost
    ? t('lostHint')
    : plugin.connectedAt && t('connectedSince', { date: formatDate(plugin.connectedAt) });

  return (
    <div
      ref={panel}
      role="group"
      aria-labelledby={statusId}
      tabIndex={-1}
      className="border-border bg-surface focus-visible:outline-ring mt-4 flex min-h-[60px] items-center gap-3 rounded-md border px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <div className="min-w-0 flex-1">
        <p id={statusId} className={cn('font-medium', lost && 'text-destructive')}>
          {t(lost ? 'lost' : 'connected')}
        </p>
        {detail && <p className="text-muted-foreground text-xs">{detail}</p>}
      </div>
      {lost ? (
        <ReconnectPluginButton plugin={plugin} className="-mr-4" />
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="-mr-4"
          onClick={(e) => dialog.open('open', e.currentTarget)}
        >
          {t('disconnect')}
        </Button>
      )}
      {dialog.shown && (
        <DisconnectDialog
          plugin={plugin}
          onClose={dialog.close}
          onDone={() => {
            dialog.close();
            // The button that opened it is gone; this reads out the new status.
            requestAnimationFrame(() => panel.current?.focus());
          }}
        />
      )}
    </div>
  );
}
