'use client';

import { CheckIcon, CopyIcon, DownloadIcon, PencilIcon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PAGE_CODE_MAX } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { apiErrorKey } from '@/libs/errorMessage';
import { cn } from '@/libs/utils';
import { useCopy } from '../../hooks/useCopy';
import type { OpenArtifact } from '../../hooks/useArtifacts';
import { DevicePreview, FIRST_SCREEN, type Screen } from '../DevicePreview';
import { fileName, previewDocument } from '../../libs/artifacts';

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
}

const ICON_BUTTON =
  'hover:bg-accent focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-md transition-colors duration-150 focus-visible:outline-2';

function download(name: string, code: string) {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads it after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Content({
  artifact,
  version,
  writing,
  draft,
  onDraft,
  onVersion,
  onClose,
  screen,
  onScreen,
  ...editing
}: ArtifactPanelProps & { screen: Screen; onScreen(screen: Screen): void }) {
  const t = useTranslations('chat.artifact');
  const tChat = useTranslations('chat');
  const { copied, copy } = useCopy();
  const { kind, versions } = artifact;
  const saved = versions[version]!.code;
  // Also in the preview: what was changed can be looked at before it is saved.
  const code = draft ?? saved;
  // What the reader picked, for as long as it is the same state: written, or being written.
  const [picked, setPicked] = useState<{ tab: string; writing: boolean } | null>(null);
  const tab = picked?.writing === writing ? picked.tab : writing ? 'code' : 'preview';
  const title = artifact.title || t(`${kind}Untitled`);
  const page = useMemo(() => (writing ? '' : previewDocument(kind, code)), [writing, kind, code]);
  const CopyStateIcon = copied ? CheckIcon : CopyIcon;

  const scroller = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (writing && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [writing, code, tab]);

  return (
    <Tabs.Root
      value={tab}
      onValueChange={(next) => setPicked({ tab: next, writing })}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex items-center gap-1 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h2>
        <button
          type="button"
          aria-label={copied ? tChat('copied') : t('copy')}
          onClick={() => copy(code)}
          className={ICON_BUTTON}
        >
          <CopyStateIcon aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          aria-label={t('download')}
          onClick={() => download(fileName(artifact), code)}
          className={ICON_BUTTON}
        >
          <DownloadIcon aria-hidden="true" className="size-4" />
        </button>
        <button type="button" aria-label={t('close')} onClick={onClose} className={ICON_BUTTON}>
          <XIcon aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 border-b px-2">
        <Tabs.List aria-label={t('views')} className="flex">
          {(['preview', 'code'] as const).map((value) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="text-muted-foreground data-[state=active]:border-primary data-[state=active]:text-foreground focus-visible:outline-ring -mb-px h-11 border-b-2 border-transparent px-3 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              {t(value)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {versions.length > 1 && (
          <select
            aria-label={t('versions')}
            value={version}
            onChange={(e) => onVersion(Number(e.target.value))}
            className="hover:bg-accent focus-visible:outline-ring h-11 rounded-sm bg-transparent px-2 text-sm focus-visible:outline-2"
          >
            {versions.map(({ editId }, i) => (
              <option key={i} value={i}>
                {t('version', { number: i + 1 })}
                {editId !== undefined && ` · ${t('byYou')}`}
              </option>
            ))}
          </select>
        )}
      </div>
      <Tabs.Content
        value="preview"
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
      >
        {writing ? (
          <p className="text-muted-foreground p-4 text-sm">{t('previewLater')}</p>
        ) : (
          <DevicePreview page={page} title={title} screen={screen} onScreen={onScreen} />
        )}
      </Tabs.Content>
      <Tabs.Content value="code" tabIndex={-1} className="flex min-h-0 flex-1 flex-col">
        {draft === null ? (
          <pre
            ref={scroller}
            tabIndex={0}
            className="bg-background focus-visible:outline-ring min-h-0 flex-1 overflow-auto p-4 font-mono text-sm [font-variant-ligatures:none] leading-[22px] focus-visible:outline-2 focus-visible:-outline-offset-2"
          >
            <code>{code}</code>
          </pre>
        ) : (
          <CodeBox key={saved} label={t('editLabel', { title })} start={draft} onChange={onDraft} />
        )}
        {!writing && <EditBar {...editing} draft={draft} saved={saved} onDraft={onDraft} />}
      </Tabs.Content>
    </Tabs.Root>
  );
}

/**
 * Holds what is typed itself: the draft comes back from the query cache a moment later, and a box
 * showing that would lose letters and move the caret.
 */
function CodeBox({
  label,
  start,
  onChange,
}: {
  label: string;
  start: string;
  onChange(code: string): void;
}) {
  const [code, setCode] = useState(start);
  return (
    <textarea
      aria-label={label}
      value={code}
      onChange={(e) => {
        setCode(e.target.value);
        onChange(e.target.value);
      }}
      autoFocus
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      wrap="off"
      className="bg-background focus-visible:outline-ring min-h-0 flex-1 resize-none overflow-auto p-4 font-mono text-base [font-variant-ligatures:none] leading-[22px] focus-visible:outline-2 focus-visible:-outline-offset-2 md:text-sm"
    />
  );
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
  const row = 'flex min-h-14 flex-wrap items-center justify-end gap-2 border-t px-3 py-1.5';
  if (draft === null) {
    return (
      <div className={row}>
        <Button type="button" variant="ghost" onClick={() => onDraft(saved)}>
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
      <Button type="button" variant="ghost" disabled={busy} onClick={() => onDraft(null)}>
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
    </div>
  );
}

/** A page of an answer, running (FR-33). */
export function ArtifactPanel(props: ArtifactPanelProps) {
  const t = useTranslations('chat.artifact');
  const title = props.artifact.title || t(`${props.artifact.kind}Untitled`);
  // The screen stays when another page is opened.
  const [screen, setScreen] = useState(FIRST_SCREEN);
  // Another page starts with its own tab.
  const content = (
    <Content key={props.artifact.key} {...props} screen={screen} onScreen={setScreen} />
  );
  if (props.wide) {
    return (
      <section
        aria-label={t('panel', { title })}
        className="bg-surface flex w-1/2 min-w-0 shrink-0 flex-col border-l"
      >
        {content}
      </section>
    );
  }
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="inset-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col rounded-none p-0">
        <DialogTitle className="sr-only">{t('panel', { title })}</DialogTitle>
        <DialogDescription className="sr-only">{t(props.artifact.kind)}</DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  );
}
