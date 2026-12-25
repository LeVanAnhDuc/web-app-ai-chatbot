'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ConversationSummary } from '@ai-chatbot/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useDeleteConversation } from '@/hooks/useConversationActions';

/** Destructive actions always confirm. "Huỷ" has the default focus (Radix focuses Cancel). */
export function DeleteConversationDialog({
  conversation,
  open,
  onOpenChange,
  onDeleted,
  onCloseAutoFocus,
}: {
  conversation: ConversationSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once the conversation is gone, before the dialog closes. */
  onDeleted?: () => void;
  /** Where focus goes when the dialog closes (default: Radix restores it). */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useTranslations('app');
  const deleteConversation = useDeleteConversation();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    const gone = await deleteConversation(conversation);
    setBusy(false);
    // On failure the dialog stays so the user can retry or cancel; a toast said why.
    if (gone) {
      onDeleted?.();
      onOpenChange(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogTitle>{t('deleteTitle')}</AlertDialogTitle>
        <AlertDialogDescription>
          {t('deleteBody', { title: conversation.title })}
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t('deleteCancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => void confirm()} disabled={busy}>
            {t('delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
