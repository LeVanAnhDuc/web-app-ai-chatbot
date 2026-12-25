'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import type { ProjectDetail } from '@ai-chatbot/shared';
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
import { useProjectActions } from '@/hooks/useProjects';

/** Says how much goes with the project; on failure the dialog stays for a retry. */
export function DeleteProjectDialog({
  project,
  onClose,
}: {
  project: ProjectDetail;
  onClose(): void;
}) {
  const t = useTranslations('projects');
  const tAll = useTranslations();
  const router = useRouter();
  const { remove } = useProjectActions();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      await remove(project.id);
    } catch (err) {
      setBusy(false);
      toast.error(tAll(apiErrorKey(err)));
      return;
    }
    // Stays busy until the page is gone.
    router.replace('/projects');
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t('deleteTitle')}</AlertDialogTitle>
        <AlertDialogDescription>
          {t('deleteBody', {
            name: project.name,
            conversations: project.conversationCount,
            documents: project.documentCount,
          })}
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => void confirm()} disabled={busy}>
            {t('delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
