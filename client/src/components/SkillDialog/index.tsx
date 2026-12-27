'use client';

import { CircleAlertIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  cleanText,
  codePointLength,
  SKILL_DESCRIPTION_MAX,
  SKILL_INSTRUCTIONS_MAX,
  SKILL_NAME,
  type FieldErrorCode,
  type Skill,
} from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useFormats } from '@/hooks/useFormats';
import { ApiError } from '@/libs/api';
import { apiErrorKey, errorKey } from '@/libs/errorMessage';
import { useSaveSkill } from '@/hooks/useSkills';
import type { SkillDraft } from '@/requests/skills';

const FIELDS = ['name', 'description', 'instructions'] as const;
type Field = (typeof FIELDS)[number];
type Errors = Partial<Record<Field, FieldErrorCode>>;

function validate(draft: SkillDraft): Errors {
  const text = (value: string, max: number): FieldErrorCode | undefined =>
    value === '' ? 'REQUIRED' : codePointLength(value) > max ? 'TEXT_TOO_LONG' : undefined;
  return {
    name: draft.name === '' ? 'REQUIRED' : SKILL_NAME.test(draft.name) ? undefined : 'NAME_INVALID',
    description: text(draft.description, SKILL_DESCRIPTION_MAX),
    instructions: text(draft.instructions, SKILL_INSTRUCTIONS_MAX),
  };
}

export interface SkillDialogProps {
  open: boolean;
  /** The skill to edit; without it the dialog creates one. */
  skill?: Skill;
  onOpenChange(open: boolean): void;
  onSaved(skill: Skill): void;
  /** Moves the focus once the dialog is gone (it has no trigger of its own to return to). */
  returnFocus?(): void;
}

export function SkillDialog({ open, skill, onOpenChange, onSaved, returnFocus }: SkillDialogProps) {
  const t = useTranslations('skills');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto min-[700px]:p-6"
        // A stray click beside the dialog must not throw away what was typed.
        onInteractOutside={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnFocus?.();
        }}
      >
        <DialogTitle className="mb-3.5">{t(skill ? 'editTitle' : 'createTitle')}</DialogTitle>
        {/* Mounted with the content, so every opening starts from a fresh form. */}
        <SkillForm
          skill={skill}
          busy={busy}
          setBusy={setBusy}
          onCancel={() => onOpenChange(false)}
          onSaved={(saved) => {
            onSaved(saved);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function SkillForm({
  skill,
  busy,
  setBusy,
  onCancel,
  onSaved,
}: {
  skill?: Skill;
  busy: boolean;
  setBusy(busy: boolean): void;
  onCancel(): void;
  onSaved(skill: Skill): void;
}) {
  const t = useTranslations('skills');
  const { formatCount } = useFormats();
  const tAll = useTranslations();
  const save = useSaveSkill();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<SkillDraft>({
    name: skill?.name ?? '',
    description: skill?.description ?? '',
    instructions: skill?.instructions ?? '',
  });
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<ReturnType<typeof apiErrorKey> | null>(null);

  function change(field: Field, value: string) {
    setDraft((d) => ({ ...d, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  }

  /** True when there was something to show; the first wrong field takes the focus. */
  function show(found: Errors): boolean {
    setErrors(found);
    const first = FIELDS.find((f) => found[f]);
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    return first !== undefined;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFailure(null);
    const clean: SkillDraft = {
      // The command is written "/dich" everywhere, so people type the slash here too.
      name: cleanText(draft.name).replace(/^\//, ''),
      description: cleanText(draft.description),
      instructions: cleanText(draft.instructions),
    };
    if (show(validate(clean))) return;
    setBusy(true);
    try {
      onSaved(await save(clean, skill?.id));
    } catch (err) {
      const fields = err instanceof ApiError ? (err.body?.fields as Errors | undefined) : undefined;
      if (!fields || !show(fields)) setFailure(apiErrorKey(err));
    } finally {
      setBusy(false);
    }
  }

  /** Label, control and the line under it: the error, else the hint, and a counter. */
  const field = (
    name: Field,
    control: (props: Record<string, unknown>) => ReactNode,
    extra: { hint?: string; counter?: string } = {},
  ) => {
    const id = `${formId}-${name}`;
    const error = errors[name];
    const note = error ? tAll(errorKey(error)) : extra.hint;
    const described = [note && `${id}-note`, extra.counter && `${id}-count`].filter(Boolean);
    return (
      <div>
        <Label htmlFor={id} className="mb-1.5">
          {t(`${name}Label`)}
        </Label>
        {control({
          id,
          name,
          value: draft[name],
          autoComplete: 'off',
          'aria-invalid': error ? true : undefined,
          'aria-describedby': described.join(' ') || undefined,
          onChange: (e: { target: { value: string } }) => change(name, e.target.value),
        })}
        {(note || extra.counter) && (
          <div className="text-muted-foreground mt-1.5 flex justify-between gap-3 text-xs">
            <span className={error && 'text-destructive flex gap-1.5'}>
              {error && <CircleAlertIcon aria-hidden="true" className="mt-px size-3.5 flex-none" />}
              {note && <span id={`${id}-note`}>{note}</span>}
            </span>
            {extra.counter && (
              <span id={`${id}-count`} className="shrink-0">
                {extra.counter}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  const length = codePointLength(cleanText(draft.instructions));
  return (
    <form ref={form} onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-3.5">
      {field(
        'name',
        (props) => (
          <Input {...props} autoCapitalize="none" spellCheck={false} className="h-12 px-3.5" />
        ),
        { hint: t('nameHint') },
      )}
      {field('description', (props) => (
        <Input {...props} className="h-12 px-3.5" />
      ))}
      {field(
        'instructions',
        (props) => (
          <Textarea {...props} />
        ),
        {
          counter: `${formatCount(length)} / ${formatCount(SKILL_INSTRUCTIONS_MAX)}`,
        },
      )}
      {failure && (
        <p role="alert" className="text-destructive text-sm">
          {tAll(failure)}
        </p>
      )}
      <div className="mt-1 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {t(skill ? 'save' : 'create')}
        </Button>
      </div>
    </form>
  );
}
