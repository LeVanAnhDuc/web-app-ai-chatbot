'use client';

import { useTranslations } from 'next-intl';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

/** Asks before code of a page that was changed and not saved is lost. */
export function DropDraftDialog({
  open,
  onClose,
  onDrop,
}: {
  open: boolean;
  onClose(): void;
  onDrop(): void;
}) {
  const t = useTranslations('chat.artifact');
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t('dropTitle')}</AlertDialogTitle>
        <AlertDialogDescription>{t('dropBody')}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('dropKeep')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onClose();
              onDrop();
            }}
          >
            {t('drop')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
