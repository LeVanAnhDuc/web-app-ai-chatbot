'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import type { AdminUserDetail } from '@ai-chatbot/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';
import { isAccessLost, useSaveUserRole } from '@/hooks/useAdmin';
import { apiErrorKey } from '@/libs/errorMessage';

/** Asks before the admin role is given or taken away; on failure it stays and says why. */
export function RoleDialog({
  user,
  onClose,
}: {
  user: AdminUserDetail['user'];
  onClose(): void;
}) {
  const t = useTranslations('admin');
  const tAll = useTranslations();
  const save = useSaveUserRole(user.id);
  // Settled on opening: the account may change underneath, the question must not.
  const [granting] = useState(user.role !== 'admin');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function confirm() {
    if (busy) return;
    setFailure(null);
    setBusy(true);
    try {
      await save(granting ? 'admin' : 'user');
      toast.success(t(granting ? 'roleGranted' : 'roleRevoked'));
      onClose();
    } catch (err) {
      setFailure(isAccessLost(err) ? t('accountGoneBody') : tAll(apiErrorKey(err)));
      setBusy(false);
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t(granting ? 'grantTitle' : 'revokeTitle')}</AlertDialogTitle>
        <AlertDialogDescription>
          {t(granting ? 'grantBody' : 'revokeBody', { email: user.email })}
        </AlertDialogDescription>
        {failure && (
          <p role="alert" className="text-destructive text-sm">
            {failure}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => void confirm()}
            disabled={busy}
            className={granting ? buttonVariants() : undefined}
          >
            {t(granting ? 'grantAdmin' : 'revokeAdmin')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
