'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { cleanText, codePointLength, INSTRUCTIONS_MAX } from '@ai-chatbot/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiErrorKey } from '@/libs/errorMessage';
import { useInstructions, useSaveInstructions } from '@/hooks/useInstructions';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { cn } from '@/libs/utils';
import { LoadState } from '@/components/LoadState';
import { useFormats } from '@/hooks/useFormats';

export function InstructionsForm() {
  const t = useTranslations('settings');
  const query = useInstructions();
  // Without the saved text there is no form: an empty box would invite saving over it.
  if (query.data === undefined) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('instructionsLoadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <Form saved={query.data} />;
}

function Form({ saved }: { saved: string }) {
  const t = useTranslations('settings');
  const { formatCount } = useFormats();
  const tAll = useTranslations();
  const save = useSaveInstructions();
  const id = useId();
  // null: untouched, so the box follows what the server has.
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const value = edited ?? saved;
  const clean = cleanText(value);
  const length = codePointLength(clean);
  const tooLong = length > INSTRUCTIONS_MAX;
  const dirty = clean !== saved;
  const guard = useLeaveGuard(dirty);

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      await save(clean);
      // Unless more was typed while it was being saved.
      setEdited((now) => (now === edited ? null : now));
      toast.success(t('saved'));
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Label htmlFor={id} className="mb-1.5 leading-5">
        {t('instructionsLabel')}
      </Label>
      <Textarea
        id={id}
        value={value}
        onChange={(e) => setEdited(e.target.value)}
        aria-invalid={tooLong || undefined}
        aria-describedby={`${id}-hint ${id}-count`}
        className="field-sizing-content max-h-[60dvh] min-h-[180px] leading-[26px]"
      />
      <div className="text-muted-foreground mt-1.5 flex justify-between gap-3 text-xs">
        <span id={`${id}-hint`} className={cn(tooLong && 'text-destructive')}>
          {tooLong ? tAll('errors.TEXT_TOO_LONG') : t('instructionsHint')}
        </span>
        <span id={`${id}-count`} className={cn('shrink-0', tooLong && 'text-destructive')}>
          {`${formatCount(length)} / ${formatCount(INSTRUCTIONS_MAX)}`}
        </span>
      </div>
      <div className="mt-4 flex justify-end">
        <Button type="submit" disabled={!dirty || tooLong || busy} className="px-[18px]">
          {t('saveInstructions')}
        </Button>
      </div>

      <AlertDialog open={guard.asking} onOpenChange={(open) => !open && guard.stay()}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('leaveTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('leaveBody')}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('stay')}</AlertDialogCancel>
            <AlertDialogAction onClick={guard.leave}>{t('leave')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
