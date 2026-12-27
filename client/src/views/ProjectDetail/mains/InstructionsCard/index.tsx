'use client';

import { PencilIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  cleanText,
  codePointLength,
  INSTRUCTIONS_MAX,
  type ProjectDetail,
} from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { apiErrorKey } from '@/libs/errorMessage';
import { useInstructions } from '@/hooks/useInstructions';
import { useProjectActions } from '@/hooks/useProjects';
import { Card } from '../../components/Card';
import { FormDialog, TextField } from '@/components/FormDialog';
import { useFormats } from '@/hooks/useFormats';
import { useDialog } from '@/hooks/useDialog';

const linkClass =
  'text-primary focus-visible:outline-ring inline-flex min-h-11 items-center rounded-sm font-medium hover:underline focus-visible:outline-2';

/** The project's own instructions, and whether those of the account apply here too. */
export function InstructionsCard({ project }: { project: ProjectDetail }) {
  const t = useTranslations('projects');
  const dialog = useDialog();
  return (
    <Card
      title={t('instructions')}
      action={
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('editInstructions')}
          className="text-muted-foreground"
          onClick={(e) => dialog.open('open', e.currentTarget)}
        >
          <PencilIcon aria-hidden="true" />
        </Button>
      }
    >
      {project.instructions ? (
        <p className="line-clamp-6 pr-2 break-words whitespace-pre-line">{project.instructions}</p>
      ) : (
        <p className="text-muted-foreground pr-2">{t('noInstructions')}</p>
      )}
      <AccountInstructions project={project} />
      {dialog.shown && <InstructionsDialog project={project} onClose={dialog.close} />}
    </Card>
  );
}

function AccountInstructions({ project }: { project: ProjectDetail }) {
  const t = useTranslations('projects');
  const tAll = useTranslations();
  const { save, show } = useProjectActions();
  const account = useInstructions();
  const [busy, setBusy] = useState(false);
  const on = project.useAccountInstructions;

  // Only the answer tells whether there is anything to switch on. A failure keeps the switch.
  if (account.isPending) return null;

  async function toggle(next: boolean) {
    if (busy) return;
    setBusy(true);
    const saved = save(project.id, { useAccountInstructions: next });
    await show(project.id, { useAccountInstructions: next });
    try {
      await saved;
    } catch (err) {
      await show(project.id, { useAccountInstructions: !next });
      toast.error(tAll(apiErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-border mt-3 border-t pt-1">
      {account.data === '' ? (
        <>
          <p className="text-muted-foreground pt-2 pr-2">{t('noAccount')}</p>
          <Link href="/settings?tab=instructions" className={linkClass}>
            {t('writeAccount')}
          </Link>
        </>
      ) : (
        <>
          <div className="flex min-h-11 items-center justify-between gap-2 font-medium">
            {t('useAccount')}
            <Switch
              aria-label={t('useAccount')}
              checked={on}
              onCheckedChange={(next) => void toggle(next)}
            />
          </div>
          {!on ? (
            <p className="text-muted-foreground pr-2">{t('accountOff')}</p>
          ) : (
            <>
              {account.data && (
                <p className="text-muted-foreground line-clamp-3 pr-2 break-words">
                  {`“${account.data}”`}
                </p>
              )}
              <Link href="/settings?tab=instructions" className={linkClass}>
                {t('openAccount')}
              </Link>
            </>
          )}
        </>
      )}
    </div>
  );
}

function InstructionsDialog({ project, onClose }: { project: ProjectDetail; onClose(): void }) {
  const t = useTranslations('projects');
  const { formatCount } = useFormats();
  const { save } = useProjectActions();
  const [value, setValue] = useState(project.instructions);
  const clean = cleanText(value);
  const length = codePointLength(clean);
  const tooLong = length > INSTRUCTIONS_MAX;
  return (
    <FormDialog
      title={t('editInstructions')}
      submitLabel={t('save')}
      disabled={tooLong}
      onSubmit={() => save(project.id, { instructions: clean })}
      onClose={onClose}
    >
      {(errors) => (
        <TextField
          name="instructions"
          label={t('instructionsLabel')}
          value={value}
          onChange={setValue}
          multiline
          error={tooLong ? 'TEXT_TOO_LONG' : errors.instructions}
          hint={t('instructionsHint')}
          counter={`${formatCount(length)} / ${formatCount(INSTRUCTIONS_MAX)}`}
        />
      )}
    </FormDialog>
  );
}
