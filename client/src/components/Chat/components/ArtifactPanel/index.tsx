'use client';

import { PencilIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { PAGE_CODE_MAX } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { apiErrorKey } from '@/libs/errorMessage';
import { cn } from '@/libs/utils';
import type { OpenArtifact } from '../../hooks/useArtifacts';
import { ArtifactView } from '../ArtifactView';
import { FIRST_SCREEN } from '../DevicePreview';
import { DropDraftDialog } from '../DropDraftDialog';
import { ShareButton } from '../ShareButton';

interface ArtifactPanelProps extends OpenArtifact {
  /** Beside the chat; otherwise over the whole screen. */
  wide: boolean;
  /** The code being changed; null while it is only shown. */
  draft: string | null;
  onDraft(code: string | null): void;
  /** Throws `ApiError`. */
  onSave(code: string): Promise<void>;
  /** The versions the user wrote before: a new one can only come after they are known. */
  edits: 'loading' | 'failed' | 'ready';
  onRetryEdits(): void;
  /** Some answer is coming in. */
  answering: boolean;
  onVersion(version: number): void;
  onClose(): void;
  /** The conversation it is in, once the server has it: it can be shared from then on. */
  sharedFrom: string | null;
}

/** Under the code: starts a change, and saves it as a new version. */
function EditBar({
  draft,
  saved,
  onDraft,
  onSave,
  edits,
  onRetryEdits,
  answering,
}: Pick<
  ArtifactPanelProps,
  'draft' | 'onDraft' | 'onSave' | 'edits' | 'onRetryEdits' | 'answering'
> & { saved: string }) {
  const t = useTranslations('chat.artifact');
  const tAll = useTranslations();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  // Saved or given up: the button that did it is gone, so the focus goes to this one.
  const editing = draft !== null;
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (!editing && wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const row = 'flex min-h-14 flex-wrap items-center justify-end gap-2 border-t px-3 py-1.5';
  if (draft === null) {
    return (
      <div className={row}>
        <Button ref={editButton} type="button" variant="ghost" onClick={() => onDraft(saved)}>
          <PencilIcon aria-hidden="true" />
          {t('edit')}
        </Button>
      </div>
    );
  }
  const tooLong = draft.length > PAGE_CODE_MAX;
  const changed = draft !== saved;
  const note = tooLong
    ? tAll('errors.TEXT_TOO_LONG')
    : edits === 'failed'
      ? t('editsFailed')
      : edits === 'loading'
        ? t('editsLoading')
        : answering
          ? t('waitForAnswer')
          : changed && t('unsaved');

  async function save() {
    setBusy(true);
    try {
      await onSave(draft!);
      toast.success(t('saved'));
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={row}>
      <p
        role="status"
        className={cn('mr-auto text-xs', tooLong ? 'text-destructive' : 'text-muted-foreground')}
      >
        {note}
      </p>
      {edits === 'failed' && (
        <Button type="button" variant="ghost" onClick={onRetryEdits}>
          {t('retry')}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        disabled={busy}
        onClick={() => (changed ? setLeaving(true) : onDraft(null))}
      >
        {t('cancel')}
      </Button>
      <Button
        type="button"
        disabled={
          busy || !changed || tooLong || answering || edits !== 'ready' || draft.trim() === ''
        }
        onClick={() => void save()}
      >
        {t('save')}
      </Button>
      <DropDraftDialog
        open={leaving}
        onClose={() => setLeaving(false)}
        onDrop={() => onDraft(null)}
      />
    </div>
  );
}

/** Holds a page beside the chat, or over the whole screen where there is no room for both. */
export function ArtifactFrame({
  title,
  kind,
  wide,
  onClose,
  children,
}: {
  title: string;
  kind: OpenArtifact['artifact']['kind'];
  wide: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  const t = useTranslations('chat.artifact');
  const label = t('panel', { title: title || t(`${kind}Untitled`) });
  if (wide) {
    return (
      <section
        aria-label={label}
        className="bg-surface flex w-1/2 min-w-0 shrink-0 flex-col border-l"
      >
        {children}
      </section>
    );
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="inset-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col rounded-none p-0">
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <DialogDescription className="sr-only">{t(kind)}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** A page of an answer, running (FR-33). */
export function ArtifactPanel({ wide, sharedFrom, ...props }: ArtifactPanelProps) {
  const { artifact, version, writing, onClose } = props;
  // The screen stays when another page is opened.
  const [screen, setScreen] = useState(FIRST_SCREEN);
  const saved = artifact.versions[version]!.code;
  return (
    <ArtifactFrame title={artifact.title} kind={artifact.kind} wide={wide} onClose={onClose}>
      <ArtifactView
        // Another page starts with its own tab.
        key={artifact.key}
        artifact={artifact}
        version={version}
        writing={writing}
        draft={props.draft}
        onDraft={props.onDraft}
        onVersion={props.onVersion}
        onClose={onClose}
        actions={
          sharedFrom !== null &&
          !writing && (
            <ShareButton
              conversationId={sharedFrom}
              page={{ key: artifact.key, code: saved }}
              unsaved={props.draft !== null && props.draft !== saved}
              compact
            />
          )
        }
        footer={<EditBar {...props} saved={saved} />}
        screen={screen}
        onScreen={setScreen}
      />
    </ArtifactFrame>
  );
}
