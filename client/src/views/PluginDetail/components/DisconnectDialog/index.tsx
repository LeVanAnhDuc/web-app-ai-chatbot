'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import type { InstalledPlugin } from '@ai-chatbot/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { usePluginActions } from '@/hooks/usePlugins';
import { apiErrorKey } from '@/libs/errorMessage';

/** Asks before the login of an app is forgotten; on failure the dialog stays for a retry. */
export function DisconnectDialog({
  plugin,
  onClose,
  onDone,
}: {
  plugin: InstalledPlugin;
  onClose(): void;
  onDone(): void;
}) {
  const t = useTranslations('plugins');
  const tAll = useTranslations();
  const { disconnect } = usePluginActions();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      await disconnect(plugin.id);
    } catch (err) {
      setBusy(false);
      toast.error(tAll(apiErrorKey(err)));
      return;
    }
    onDone();
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t('disconnectTitle', { name: plugin.name })}</AlertDialogTitle>
        <AlertDialogDescription>
          {t('disconnectBody', { name: plugin.name })}
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => void confirm()} disabled={busy}>
            {t('disconnect')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
