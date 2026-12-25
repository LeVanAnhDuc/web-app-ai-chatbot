'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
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
import { apiErrorKey } from '@/libs/errorMessage';
import { usePluginActions } from '@/hooks/usePlugins';

/** Destructive actions always confirm; on failure the dialog stays for a retry. */
export function RemovePluginDialog({
  plugin,
  onClose,
}: {
  plugin: InstalledPlugin;
  onClose(): void;
}) {
  const t = useTranslations('plugins');
  const tAll = useTranslations();
  const router = useRouter();
  const { remove } = usePluginActions();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      await remove(plugin.id);
    } catch (err) {
      setBusy(false);
      toast.error(tAll(apiErrorKey(err)));
      return;
    }
    // Stays busy until the page is gone.
    router.replace('/plugins?tab=installed');
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t('removeTitle')}</AlertDialogTitle>
        <AlertDialogDescription>{t('removeBody', { name: plugin.name })}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => void confirm()} disabled={busy}>
            {t('remove')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
