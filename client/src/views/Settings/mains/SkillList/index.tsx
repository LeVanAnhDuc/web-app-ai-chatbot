'use client';

import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type { Skill } from '@ai-chatbot/shared';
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
import { apiErrorKey } from '@/libs/errorMessage';
import { useDeleteSkill, useSkills } from '@/hooks/useSkills';
import { LoadState } from '@/components/LoadState';
import { SkillDialog } from '@/components/SkillDialog';

export function SkillList() {
  const t = useTranslations('settings');
  const tSkills = useTranslations('skills');
  const query = useSkills();
  const [form, setForm] = useState<{ open: boolean; skill?: Skill }>({ open: false });
  const [deleting, setDeleting] = useState<Skill | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  // The button that opened a dialog; its row may be gone when the dialog closes.
  const opener = useRef<HTMLElement | null>(null);

  function openForm(from: HTMLElement, skill?: Skill) {
    opener.current = from;
    setForm({ open: true, skill });
  }

  function returnFocus() {
    (opener.current?.isConnected ? opener.current : createButton.current)?.focus();
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-muted-foreground max-w-[62ch] flex-1 basis-60 text-sm">
          {t.rich('skillsLead', { b: (chunks) => <b className="text-foreground">{chunks}</b> })}
        </p>
        <Button
          ref={createButton}
          type="button"
          className="px-[18px]"
          onClick={(e) => openForm(e.currentTarget)}
        >
          <PlusIcon aria-hidden="true" />
          {tSkills('create')}
        </Button>
      </div>

      {query.data === undefined ? (
        <LoadState
          failed={query.isError && !query.isFetching}
          message={tSkills('loadFailed')}
          onRetry={() => void query.refetch()}
        />
      ) : query.data.length === 0 ? (
        <div className="border-border mt-4 border-t py-8 text-center text-sm">
          <p className="font-medium">{t('noSkills')}</p>
          <p className="text-muted-foreground mt-1">{t('noSkillsHint')}</p>
        </div>
      ) : (
        <ul className="border-border mt-4 border-t">
          {query.data.map((skill) => (
            <li
              key={skill.id}
              className="border-border flex min-h-[60px] items-center gap-1 border-b py-2"
            >
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">/{skill.name}</p>
                <p className="text-muted-foreground truncate">{skill.description}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('editSkill', { name: skill.name })}
                className="text-muted-foreground"
                onClick={(e) => openForm(e.currentTarget, skill)}
              >
                <PencilIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('deleteSkillOf', { name: skill.name })}
                className="text-muted-foreground"
                onClick={(e) => {
                  opener.current = e.currentTarget;
                  setDeleting(skill);
                }}
              >
                <Trash2Icon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <SkillDialog
        open={form.open}
        skill={form.skill}
        onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
        onSaved={() => undefined}
        returnFocus={returnFocus}
      />
      {deleting && (
        <DeleteSkillDialog
          skill={deleting}
          onClose={() => {
            setDeleting(null);
            // Unmounted with its row, so Radix has nothing to return the focus to.
            requestAnimationFrame(returnFocus);
          }}
        />
      )}
    </div>
  );
}

/** Destructive actions always confirm; on failure the dialog stays for a retry. */
function DeleteSkillDialog({ skill, onClose }: { skill: Skill; onClose(): void }) {
  const t = useTranslations('settings');
  const tAll = useTranslations();
  const deleteSkill = useDeleteSkill();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      await deleteSkill(skill.id);
    } catch (err) {
      setBusy(false);
      toast.error(tAll(apiErrorKey(err)));
      return;
    }
    onClose();
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t('deleteTitle')}</AlertDialogTitle>
        <AlertDialogDescription>{t('deleteBody', { name: skill.name })}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tAll('skills.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => void confirm()} disabled={busy}>
            {t('deleteSkill')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
