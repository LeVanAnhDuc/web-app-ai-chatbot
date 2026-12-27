'use client';

import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MESSAGE_MAX, type AttachmentInfo } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { FileChip } from '../FileChip';
import { SkillChipButton } from '../SkillChip';

// 8 lines of the 26px message line height, like the composer, then the box scrolls.
const MAX_HEIGHT_PX = 8 * 26;

export interface EditMessageProps {
  initial: string;
  /** The skill the message used, which the edit keeps unless its chip is removed. */
  skillName: string | null;
  /** The files of the message, which the edit keeps unless they are removed. */
  files: AttachmentInfo[];
  /** How many messages after this one sending would delete. */
  laterCount: number;
  /** One of them changed something in another app. */
  laterWrites: boolean;
  /** No usable model: nothing can be sent. */
  disabled: boolean;
  onCancel(): void;
  onSubmit(text: string, keepSkill: boolean, files: AttachmentInfo[]): void;
}

/** Takes the place of the bubble while a sent message is edited (MASTER "Messages"). */
export function EditMessage({
  initial,
  skillName,
  files,
  laterCount,
  laterWrites,
  disabled,
  onCancel,
  onSubmit,
}: EditMessageProps) {
  const t = useTranslations('chat');
  const tErrors = useTranslations('errors');
  const [draft, setDraft] = useState(initial);
  const [skill, setSkill] = useState(skillName);
  const [kept, setKept] = useState(files);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const noteId = useId();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [draft]);

  const text = draft.trim();
  const problem =
    text === ''
      ? tErrors('MESSAGE_EMPTY')
      : text.length > MESSAGE_MAX
        ? t('tooLong', { max: String(MESSAGE_MAX).replace(/\B(?=(\d{3})+(?!\d))/g, '.') })
        : null;
  const canSend = problem === null && !disabled;

  function submit() {
    if (canSend) onSubmit(text, skill !== null, kept);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Keys that belong to an input method (Telex/VNI, CJK) are not ours: see Composer.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const { selectionStart, selectionEnd } = e.currentTarget;
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    } else if (e.key === 'Backspace' && skill && selectionStart === 0 && selectionEnd === 0) {
      e.preventDefault();
      setSkill(null);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="bg-surface border-input focus-within:outline-ring rounded-lg border pt-3 pr-3 pb-2.5 pl-4 focus-within:outline-2 focus-within:outline-offset-2">
      {kept.length > 0 && (
        <ul
          aria-label={t('files.list')}
          className="mb-2 grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap"
        >
          {kept.map((file) => (
            <li key={file.id} className="min-w-0 sm:w-[220px]">
              <FileChip
                name={file.name}
                kind={file.kind}
                info={file}
                onRemove={() => {
                  setKept(kept.filter(({ id }) => id !== file.id));
                  box.current?.focus();
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {skill && (
        <SkillChipButton
          name={skill}
          onRemove={() => {
            setSkill(null);
            box.current?.focus();
          }}
          className="-mt-2 -ml-1"
        />
      )}
      <textarea
        ref={box}
        aria-label={t('edit')}
        aria-describedby={noteId}
        aria-invalid={problem !== null}
        rows={2}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        style={{ maxHeight: MAX_HEIGHT_PX }}
        className="block min-h-[52px] w-full resize-none overflow-y-auto bg-transparent leading-[26px] outline-none"
      />
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        <div id={noteId} className="grow basis-full text-sm min-[700px]:basis-[200px]">
          {problem && <p className="text-destructive">{problem}</p>}
          {laterCount > 0 && (
            <p className="text-muted-foreground">{t('editLater', { count: laterCount })}</p>
          )}{' '}
          {laterWrites && <p className="text-muted-foreground">{t('editWrites')}</p>}
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('editCancel')}
        </Button>
        <Button type="button" disabled={!canSend} onClick={submit}>
          {t('sendAgain')}
        </Button>
      </div>
    </div>
  );
}
