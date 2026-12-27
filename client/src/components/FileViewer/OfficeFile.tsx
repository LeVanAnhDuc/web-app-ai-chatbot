'use client';

import dynamic from 'next/dynamic';
import { PencilIcon, RotateCcwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type { AttachmentInfo, FileVersion, OfficeLoss } from '@ai-chatbot/shared';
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
import { useFileContent, useFileVersions, useSaveFileVersion } from '@/hooks/useFileContent';
import { useFormats } from '@/hooks/useFormats';
import { ApiError } from '@/libs/api';
import { apiErrorKey, errorKey } from '@/libs/errorMessage';
import type { EditorHandle } from '@/libs/officeEditor';
import { saveBlob } from '@/libs/saveBlob';
import { DownloadButton } from './DownloadButton';
import { FileTabs } from './FileTabs';

// Only who edits a file loads its editor.
const EDITORS = {
  docx: dynamic(() => import('@/components/WordEditor'), { ssr: false }),
  xlsx: dynamic(() => import('@/components/SheetEditor'), { ssr: false }),
};

/** A changed file that waits: the user is told first what it lacks. */
interface Asked {
  file: Blob;
  losses: OfficeLoss[];
}

const saveError = (err: unknown) => {
  const field = err instanceof ApiError ? err.body?.fields?.file : undefined;
  return field ? errorKey(field) : apiErrorKey(err);
};

/** A Word or Excel file: its versions, how each looks, and an editor for the newest. */
export function OfficeFile({
  file,
  format,
  version,
  dirty,
  onDirty,
  onLeave,
}: {
  file: AttachmentInfo;
  format: 'docx' | 'xlsx';
  /** The version to begin with; without it the newest. */
  version?: number;
  /** Whether something was changed that is not saved. */
  dirty: boolean;
  onDirty(dirty: boolean): void;
  /** Gives up what is being edited, once the user has agreed to lose it. */
  onLeave(then: () => void): void;
}) {
  const t = useTranslations('files');
  const tAll = useTranslations();
  const { data, isError, isFetching, refetch } = useFileVersions(file.id);
  const save = useSaveFileVersion(file.id);
  const [chosen, setChosen] = useState<string | null>(null);
  /** The version that is being edited. */
  const [editing, setEditing] = useState<string | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [conflict, setConflict] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const editor = useRef<EditorHandle>(null);

  if (!data) {
    return (
      <LoadState
        failed={isError && !isFetching}
        message={t('openFailed')}
        onRetry={() => void refetch()}
      />
    );
  }
  const { items } = data;
  const newest = items.at(-1)!;
  const shown =
    items.find((v) => v.id === chosen) ?? items.find((v) => v.version === version) ?? newest;

  function done() {
    setEditing(null);
    setConflict(null);
    onDirty(false);
  }

  async function store(content: Blob, baseId: string, said: 'edit.saved' | 'usedAgain') {
    if (busy) return;
    setBusy(true);
    try {
      const made = await save(baseId, content);
      done();
      setChosen(made.id);
      toast.success(t(said, { number: String(made.version) }));
    } catch (err) {
      const isChanged = err instanceof ApiError && err.body?.code === 'FILE_CHANGED';
      if (isChanged && editing) setConflict(content);
      else toast.error(tAll(saveError(err)));
      if (isChanged) void refetch();
    } finally {
      setBusy(false);
    }
  }

  function saveEdits() {
    const saved = editor.current!.save();
    if (!saved) return;
    const content = new Blob([new Uint8Array(saved.bytes)]);
    if (saved.losses.length > 0) setAsked({ file: content, losses: saved.losses });
    else void store(content, editing!, 'edit.saved');
  }

  const Editor = EDITORS[format];
  return (
    <div className="flex h-[80dvh] min-h-0 flex-col">
      {editing ? (
        <div className="flex shrink-0 items-center justify-end gap-2 pb-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => onLeave(done)}>
            {t('edit.cancel')}
          </Button>
          <Button type="button" disabled={busy || !dirty} onClick={saveEdits}>
            {t(busy ? 'edit.saving' : 'edit.save')}
          </Button>
        </div>
      ) : (
        <div className="flex shrink-0 flex-wrap items-center gap-2 pb-2">
          {items.length > 1 && (
            <VersionSelect items={items} value={shown.id} onChange={setChosen} />
          )}
          <span className="flex-1" />
          {shown === newest ? (
            <Button type="button" variant="outline" onClick={() => setEditing(newest.id)}>
              <PencilIcon aria-hidden="true" />
              {t('edit.start')}
            </Button>
          ) : (
            <UseAgain
              id={shown.id}
              busy={busy}
              onUse={(content) => void store(content, newest.id, 'usedAgain')}
            />
          )}
          <DownloadButton id={shown.id} name={file.name} />
        </div>
      )}
      {conflict && (
        <div
          role="alert"
          className="bg-destructive-tint mb-2 flex shrink-0 flex-wrap items-center gap-2 rounded-md p-3 text-sm"
        >
          <p className="min-w-[240px] flex-1">{t('edit.conflict')}</p>
          <Button type="button" variant="outline" onClick={() => saveBlob(conflict, file.name)}>
            {t('edit.conflictDownload')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              done();
              setChosen(newest.id);
            }}
          >
            {t('edit.conflictOpen')}
          </Button>
        </div>
      )}
      {editing ? (
        // What is typed while it is saved would not be in it.
        <div inert={busy} className="flex min-h-0 flex-1 flex-col">
          <EditorPane id={editing} Editor={Editor} handle={editor} onDirty={onDirty} />
        </div>
      ) : (
        <FileTabs key={shown.id} id={shown.id} format={format} cut={shown.cut} />
      )}
      {asked && (
        <AlertDialog open onOpenChange={(open) => !open && setAsked(null)}>
          <AlertDialogContent>
            <AlertDialogTitle>{t('edit.lossTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('edit.lossBody')}</AlertDialogDescription>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              {asked.losses.map((loss) => (
                <li key={loss}>{t(`lost.${loss}`)}</li>
              ))}
            </ul>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('edit.lossBack')}</AlertDialogCancel>
              <AlertDialogAction onClick={() => void store(asked.file, editing!, 'edit.saved')}>
                {t('edit.lossSave')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

function EditorPane({
  id,
  Editor,
  handle,
  onDirty,
}: {
  id: string;
  Editor: (typeof EDITORS)['docx'];
  handle: React.RefObject<EditorHandle | null>;
  onDirty(dirty: boolean): void;
}) {
  const t = useTranslations('files');
  const { data, isError, isFetching, refetch } = useFileContent(id);
  if (data) return <Editor blob={data} onDirty={onDirty} handle={handle} />;
  return (
    <LoadState
      failed={isError && !isFetching}
      message={t('openFailed')}
      onRetry={() => void refetch()}
    />
  );
}

function VersionSelect({
  items,
  value,
  onChange,
}: {
  items: FileVersion[];
  value: string;
  onChange(id: string): void;
}) {
  const t = useTranslations('files');
  const { formatDateTime } = useFormats();
  const whoOf = ({ version, author }: FileVersion) => {
    if (version === 1) return t(author === 'ai' ? 'firstAi' : 'first');
    return t(author === 'ai' ? 'byAi' : 'byYou');
  };
  return (
    <select
      aria-label={t('versions')}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      className="border-border bg-surface focus-visible:outline-ring h-11 max-w-full min-w-0 truncate rounded-md border px-3 text-sm focus-visible:outline-2"
    >
      {items.toReversed().map((v) => (
        <option key={v.id} value={v.id}>
          {t('versionLine', {
            number: String(v.version),
            who: whoOf(v),
            time: formatDateTime(v.createdAt),
          })}
        </option>
      ))}
    </select>
  );
}

/** Makes an old version the newest again: nothing that came after it is lost. */
function UseAgain({ id, busy, onUse }: { id: string; busy: boolean; onUse(file: Blob): void }) {
  const t = useTranslations('files');
  const { data } = useFileContent(id);
  return (
    <Button
      type="button"
      variant="outline"
      disabled={busy || !data}
      onClick={() => data && onUse(data)}
    >
      <RotateCcwIcon aria-hidden="true" />
      {t('useAgain')}
    </Button>
  );
}
