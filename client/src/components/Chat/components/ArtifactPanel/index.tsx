'use client';

import { CheckIcon, CopyIcon, DownloadIcon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useCopy } from '../../hooks/useCopy';
import type { OpenArtifact } from '../../hooks/useArtifacts';
import { fileName, previewDocument } from '../../libs/artifacts';

interface ArtifactPanelProps extends OpenArtifact {
  /** Beside the chat; otherwise over the whole screen. */
  wide: boolean;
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

function Content({ artifact, version, writing, onVersion, onClose }: ArtifactPanelProps) {
  const t = useTranslations('chat.artifact');
  const tChat = useTranslations('chat');
  const { copied, copy } = useCopy();
  const { kind, versions } = artifact;
  const { code } = versions[version]!;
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
            {versions.map((_, i) => (
              <option key={i} value={i}>
                {t('version', { number: i + 1 })}
              </option>
            ))}
          </select>
        )}
      </div>
      <Tabs.Content
        value="preview"
        tabIndex={-1}
        className="min-h-0 flex-1 bg-white [color-scheme:light]"
      >
        {writing ? (
          <p className="text-muted-foreground p-4 text-sm">{t('previewLater')}</p>
        ) : (
          // Untrusted: an origin of its own, and a policy inside (ADR-0024).
          <iframe
            key={page}
            title={t('frame', { title })}
            srcDoc={page}
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            className="size-full border-0"
          />
        )}
      </Tabs.Content>
      <Tabs.Content value="code" tabIndex={-1} className="flex min-h-0 flex-1">
        <pre
          ref={scroller}
          tabIndex={0}
          className="bg-background focus-visible:outline-ring flex-1 overflow-auto p-4 font-mono text-sm [font-variant-ligatures:none] leading-[22px] focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <code>{code}</code>
        </pre>
      </Tabs.Content>
    </Tabs.Root>
  );
}

/** A page of an answer, running (FR-33). */
export function ArtifactPanel(props: ArtifactPanelProps) {
  const t = useTranslations('chat.artifact');
  const title = props.artifact.title || t(`${props.artifact.kind}Untitled`);
  // Another page starts with its own tab.
  const content = <Content key={props.artifact.key} {...props} />;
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
