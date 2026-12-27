'use client';

import { DownloadIcon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import type { ReactNode } from 'react';
import type { AttachmentInfo, FileFormat } from '@ai-chatbot/shared';
import { AttachmentImage } from '@/components/AttachmentImage';
import { LoadState } from '@/components/LoadState';
import { PdfPages } from '@/components/PdfPages';
import { SheetGrid } from '@/components/SheetGrid';
import { WordPages } from '@/components/WordPages';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useFileContent, useFileText } from '@/hooks/useFileContent';
import { saveBlob } from '@/libs/saveBlob';

const ICON =
  'hover:bg-accent focus-visible:outline-ring flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-2';
const TAB =
  'text-muted-foreground hover:text-foreground data-[state=active]:text-foreground data-[state=active]:border-primary focus-visible:outline-ring h-11 border-b-2 border-transparent px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2';
const PANE = 'flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden';

const VIEWS = { pdf: PdfPages, docx: WordPages, xlsx: SheetGrid };

function Original({ id, format }: { id: string; format: FileFormat }) {
  const t = useTranslations('files');
  const { data, isError, isFetching, refetch } = useFileContent(id);
  const View = VIEWS[format];
  if (data) return <View blob={data} />;
  return (
    <div className="px-3">
      <LoadState
        failed={isError && !isFetching}
        message={t('openFailed')}
        onRetry={() => void refetch()}
      />
    </div>
  );
}

function Text({ file: { id, cut } }: { file: AttachmentInfo }) {
  const t = useTranslations('files');
  const { data, isError, isFetching, refetch } = useFileText(id);
  if (data === undefined) {
    return (
      <div className="px-3">
        <LoadState
          failed={isError && !isFetching}
          message={t('openFailed')}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={t('text')}
      className="bg-background focus-visible:outline-ring min-h-0 flex-1 overflow-auto p-4 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <pre className="mx-auto max-w-[860px] font-sans text-sm leading-6 break-words whitespace-pre-wrap">
        {data}
      </pre>
      {cut && (
        <p className="text-muted-foreground mx-auto mt-4 max-w-[860px] text-xs">{t('cut')}</p>
      )}
    </div>
  );
}

function DownloadButton({ file }: { file: AttachmentInfo }) {
  const t = useTranslations('files');
  const { data } = useFileContent(file.id);
  return (
    <button
      type="button"
      aria-label={t('download')}
      disabled={!data}
      onClick={() => data && saveBlob(data, file.name)}
      className={`${ICON} disabled:opacity-50`}
    >
      <DownloadIcon aria-hidden="true" className="size-4" />
    </button>
  );
}

/** What a sent file looks like, in full. `children` is the button that opens it. */
export function FileViewer({ file, children }: { file: AttachmentInfo; children: ReactNode }) {
  const t = useTranslations('files');
  const isImage = file.kind === 'image';
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[92dvh] max-w-[min(1100px,96vw)] flex-col p-3"
      >
        <div className="mb-2 flex shrink-0 items-center gap-1 pl-1">
          <DialogTitle className="min-w-0 flex-1 truncate text-sm">{file.name}</DialogTitle>
          {(isImage || file.format) && <DownloadButton file={file} />}
          <DialogClose aria-label={t('close')} className={ICON}>
            <XIcon aria-hidden="true" className="size-4" />
          </DialogClose>
        </div>
        {isImage ? (
          <AttachmentImage
            id={file.id}
            alt={file.name}
            className="mx-auto max-h-[78vh] min-h-16 max-w-full object-contain"
          />
        ) : file.format ? (
          <Tabs.Root defaultValue="original" className="flex h-[80dvh] min-h-0 flex-col">
            <Tabs.List className="flex shrink-0 border-b">
              <Tabs.Trigger value="original" className={TAB}>
                {t('original')}
              </Tabs.Trigger>
              <Tabs.Trigger value="text" className={TAB}>
                {t('textTab')}
              </Tabs.Trigger>
            </Tabs.List>
            {/* Stays, so that the place in the file is kept. */}
            <Tabs.Content value="original" forceMount tabIndex={-1} className={PANE}>
              <Original id={file.id} format={file.format} />
            </Tabs.Content>
            <Tabs.Content value="text" tabIndex={-1} className={PANE}>
              <Text file={file} />
            </Tabs.Content>
          </Tabs.Root>
        ) : (
          <div className="flex h-[80dvh] min-h-0 flex-col">
            <Text file={file} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
