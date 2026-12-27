'use client';

import { MessageSquareIcon, Trash2Icon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ATTACHMENTS_BYTES_PER_USER, type StoredFile } from '@ai-chatbot/shared';
import { FileThumb } from '@/components/FileChip';
import { FileViewer } from '@/components/FileViewer';
import { LoadState } from '@/components/LoadState';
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
import { useFormats } from '@/hooks/useFormats';
import { useLoadMore } from '@/hooks/useLoadMore';
import { useDeleteStoredFile, useStoredFiles } from '@/hooks/useStoredFiles';
import { apiErrorKey } from '@/libs/errorMessage';

/** Every file the account has sent, and the room they take. */
export function FileList() {
  const t = useTranslations('files');
  const query = useStoredFiles();
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const end = useLoadMore(hasNextPage && !isFetchingNextPage && !isFetchNextPageError, () =>
    fetchNextPage(),
  );
  const [deleting, setDeleting] = useState<StoredFile | null>(null);
  const heading = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  const pages = query.data?.pages;
  if (!pages) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('loadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const files = pages.flatMap((p) => p.items);
  return (
    <div>
      <p ref={heading} tabIndex={-1} className="text-muted-foreground max-w-[62ch] text-sm">
        {t('lead')}
      </p>
      <Storage used={pages[0]!.used} />
      {files.length === 0 ? (
        <div className="border-border mt-5 border-t py-8 text-center text-sm">
          <p className="font-medium">{t('empty')}</p>
          <p className="text-muted-foreground mt-1">{t('emptyHint')}</p>
        </div>
      ) : (
        <ul aria-label={t('title')} className="border-border mt-5 border-t">
          {files.map((file) => (
            <Row
              key={file.id}
              file={file}
              onDelete={(from) => {
                opener.current = from;
                setDeleting(file);
              }}
            />
          ))}
        </ul>
      )}
      {(isFetchingNextPage || isFetchNextPageError) && (
        <LoadState
          failed={!isFetchingNextPage}
          message={t('loadFailed')}
          onRetry={() => void fetchNextPage()}
        />
      )}
      <div ref={end} aria-hidden="true" className="h-px" />
      {deleting && (
        <DeleteDialog
          file={deleting}
          onClose={() => {
            setDeleting(null);
            // The row, and the button in it, may be gone.
            requestAnimationFrame(() =>
              (opener.current?.isConnected ? opener.current : heading.current)?.focus(),
            );
          }}
        />
      )}
    </div>
  );
}

function Storage({ used }: { used: number }) {
  const t = useTranslations('files');
  const { formatSize } = useFormats();
  const max = ATTACHMENTS_BYTES_PER_USER;
  const text = t('used', { used: formatSize(used), max: formatSize(max) });
  return (
    <div className="mt-4 max-w-[420px]">
      <p className="text-sm font-medium">{text}</p>
      <div
        role="meter"
        aria-label={t('storage')}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(used, max)}
        aria-valuetext={text}
        className="bg-border mt-2 h-1 overflow-hidden rounded-full"
      >
        <div
          className={used >= max * 0.9 ? 'bg-destructive h-full' : 'bg-primary h-full'}
          style={{ width: `${Math.min(100, (used / max) * 100)}%` }}
        />
      </div>
    </div>
  );
}

function Row({ file, onDelete }: { file: StoredFile; onDelete(from: HTMLElement): void }) {
  const t = useTranslations('files');
  const { formatDate, formatSize } = useFormats();
  const { name, conversation, messageId, size, createdAt } = file;
  return (
    <li className="border-border flex min-h-[64px] items-center gap-1 border-b py-1.5">
      <FileViewer file={file}>
        <button
          type="button"
          aria-label={t('open', { name })}
          className="hover:bg-accent focus-visible:outline-ring flex min-h-[52px] min-w-0 flex-1 items-center gap-3 rounded-md px-2 text-left text-sm transition-colors duration-150 focus-visible:outline-2"
        >
          <FileThumb file={file} />
          <span className="min-w-0">
            <span className="block truncate font-medium">{name}</span>
            <span className="text-muted-foreground block truncate text-xs">
              {`${formatSize(size)} · ${formatDate(createdAt)}`}
              <span className="min-[700px]:hidden">{` · ${conversation.title}`}</span>
            </span>
          </span>
        </button>
      </FileViewer>
      <Link
        href={`/c/${conversation.id}${messageId === null ? '' : `?m=${encodeURIComponent(messageId)}`}`}
        aria-label={t('openChat', { title: conversation.title })}
        className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-ring flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md px-3 text-sm transition-colors duration-150 focus-visible:outline-2 min-[700px]:w-[280px] min-[700px]:justify-start"
      >
        <MessageSquareIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="hidden truncate min-[700px]:block">{conversation.title}</span>
      </Link>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('deleteOf', { name })}
        className="text-muted-foreground"
        onClick={(e) => onDelete(e.currentTarget)}
      >
        <Trash2Icon aria-hidden="true" />
      </Button>
    </li>
  );
}

/** Stays open for another try when it fails. */
function DeleteDialog({ file, onClose }: { file: StoredFile; onClose(): void }) {
  const t = useTranslations('files');
  const tAll = useTranslations();
  const remove = useDeleteStoredFile();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      await remove(file.id);
    } catch (err) {
      setBusy(false);
      toast.error(tAll(apiErrorKey(err)));
      return;
    }
    toast.success(t('deleted'));
    onClose();
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t('deleteTitle')}</AlertDialogTitle>
        <AlertDialogDescription>
          {t('deleteBody', { name: file.name })}
          {/\.(docx|xlsx)$/i.test(file.name) && ` ${t('deleteVersions')}`}
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t('keep')}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              void confirm();
            }}
          >
            {t('delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
