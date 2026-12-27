'use client';

import { CheckIcon, CopyIcon, DownloadIcon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { saveBlob } from '@/libs/saveBlob';
import { useCopy } from '@/hooks/useCopy';
import type { OpenArtifact } from '../../hooks/useArtifacts';
import { DevicePreview, type Screen } from '../DevicePreview';
import { fileName, previewDocument } from '../../libs/artifacts';

export interface ArtifactViewProps extends OpenArtifact {
  /** The code being changed; null while it is only shown. */
  draft?: string | null;
  onDraft?(code: string): void;
  onVersion?(version: number): void;
  /** Without it there is nothing to close. */
  onClose?(): void;
  /** Whose version the user's own is called: a visitor of a link is not that user. */
  editedBy?: 'byYou' | 'byOwner';
  /** More buttons beside the title. */
  actions?: ReactNode;
  /** Under the code, once it is written. */
  footer?: ReactNode;
  screen: Screen;
  onScreen(screen: Screen): void;
}

const ICON_BUTTON =
  'hover:bg-accent focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-md transition-colors duration-150 focus-visible:outline-2';

/** As plain text, so that the browser never opens the page itself. */
const download = (name: string, code: string) =>
  saveBlob(new Blob([code], { type: 'text/plain;charset=utf-8' }), name);

/** One version of a page: running, or its code. */
export function ArtifactView({
  artifact,
  version,
  writing,
  draft = null,
  onDraft,
  onVersion,
  onClose,
  editedBy = 'byYou',
  actions,
  footer,
  screen,
  onScreen,
}: ArtifactViewProps) {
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
        {actions}
        {onClose && (
          <button type="button" aria-label={t('close')} onClick={onClose} className={ICON_BUTTON}>
            <XIcon aria-hidden="true" className="size-4" />
          </button>
        )}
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
            onChange={(e) => onVersion?.(Number(e.target.value))}
            className="hover:bg-accent focus-visible:outline-ring h-11 rounded-sm bg-transparent px-2 text-sm focus-visible:outline-2"
          >
            {versions.map(({ editId }, i) => (
              <option key={i} value={i}>
                {t('version', { number: i + 1 })}
                {editId !== undefined && ` · ${t(editedBy)}`}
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
          <CodeBox
            key={saved}
            label={t('editLabel', { title })}
            start={draft}
            onChange={(next) => onDraft?.(next)}
          />
        )}
        {!writing && footer}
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
