'use client';

import { FileText, PlusIcon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { DOCUMENTS_CHARS_MAX, type ProjectDetail } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { useFormats } from '@/hooks/useFormats';
import { apiErrorKey } from '@/libs/errorMessage';
import { useProjectActions } from '@/hooks/useProjects';
import { Card } from '../../components/Card';
import { DocumentDialog } from '../../components/DocumentDialog';
import { useDialog } from '@/hooks/useDialog';

export function DocumentsCard({ project }: { project: ProjectDetail }) {
  const t = useTranslations('projects');
  const { formatCount } = useFormats();
  const tAll = useTranslations();
  const { removeDocument } = useProjectActions();
  const dialog = useDialog();
  const add = useRef<HTMLButtonElement>(null);
  const [removing, setRemoving] = useState(false);
  const used = project.documentChars;

  async function remove(id: string) {
    if (removing) return;
    setRemoving(true);
    try {
      await removeDocument(project.id, id);
      add.current?.focus(); // the button that had it goes with the row
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Card
      title={t('documents')}
      action={
        <Button
          ref={add}
          type="button"
          variant="ghost"
          className="px-3"
          onClick={(e) => dialog.open('open', e.currentTarget)}
        >
          <PlusIcon aria-hidden="true" />
          {t('addDocument')}
        </Button>
      }
    >
      {project.documents.length === 0 ? (
        <p className="text-muted-foreground pr-2">{t('noDocuments')}</p>
      ) : (
        <ul>
          {project.documents.map((doc) => (
            <li key={doc.id} className="flex min-h-11 items-center gap-2">
              <FileText aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{doc.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('removeDocument', { name: doc.name })}
                className="text-muted-foreground"
                onClick={() => void remove(doc.id)}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 pr-2">
        <div
          role="meter"
          aria-label={t('documentsUsed')}
          aria-valuemin={0}
          aria-valuemax={DOCUMENTS_CHARS_MAX}
          aria-valuenow={used}
          className="bg-border h-1 overflow-hidden rounded-full"
        >
          <div
            className="bg-primary h-full"
            style={{ width: `${Math.min(100, (used / DOCUMENTS_CHARS_MAX) * 100)}%` }}
          />
        </div>
        <p className="text-muted-foreground mt-1.5 text-xs">
          {t('documentChars', {
            used: formatCount(used),
            max: formatCount(DOCUMENTS_CHARS_MAX),
          })}
        </p>
      </div>
      {dialog.shown && <DocumentDialog project={project} onClose={dialog.close} />}
    </Card>
  );
}
