'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import {
  cleanText,
  codePointLength,
  DOCUMENT_NAME_MAX,
  DOCUMENTS_CHARS_MAX,
  type ProjectDetail,
} from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { useProjectActions } from '@/hooks/useProjects';
import { readTextFile } from '@/libs/readTextFile';
import { FormDialog, TextField } from '@/components/FormDialog';
import { useFormats } from '@/hooks/useFormats';

const REASON = { type: 'fileType', encoding: 'fileEncoding', 'too-large': 'fileTooLarge' } as const;

/** Text from a file or pasted; a file only fills the form, so it can be looked at first. */
export function DocumentDialog({ project, onClose }: { project: ProjectDetail; onClose(): void }) {
  const t = useTranslations('projects');
  const { formatCount } = useFormats();
  const { addDocument } = useProjectActions();
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [refused, setRefused] = useState<keyof typeof REASON | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const draft = { name: cleanText(name), content: cleanText(content) };
  const length = codePointLength(draft.content);
  const left = Math.max(0, DOCUMENTS_CHARS_MAX - project.documentChars);
  const tooLong = length > left;

  async function pick(file: File) {
    setRefused(null);
    const read = await readTextFile(file);
    if (!read.ok) {
      setRefused(read.reason);
      return;
    }
    setName(Array.from(read.name).slice(0, DOCUMENT_NAME_MAX).join(''));
    setContent(read.text);
  }

  return (
    <FormDialog
      title={t('documentTitle')}
      submitLabel={t('documentTitle')}
      disabled={tooLong}
      validate={() => ({
        name:
          draft.name === ''
            ? 'REQUIRED'
            : codePointLength(draft.name) > DOCUMENT_NAME_MAX
              ? 'TEXT_TOO_LONG'
              : undefined,
        content: draft.content === '' ? 'REQUIRED' : undefined,
      })}
      onSubmit={() => addDocument(project.id, draft)}
      onClose={onClose}
    >
      {(errors) => (
        <>
          <div>
            <input
              ref={input}
              type="file"
              accept=".txt,.md"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void pick(file);
                e.target.value = ''; // so the same file can be picked again
              }}
            />
            <Button type="button" variant="outline" onClick={() => input.current?.click()}>
              {t('pickFile')}
            </Button>
            {refused ? (
              <p role="alert" className="text-destructive mt-1.5 text-sm">
                {t(REASON[refused])}
              </p>
            ) : (
              <p className="text-muted-foreground mt-1.5 text-sm">{t('orPaste')}</p>
            )}
          </div>
          <TextField
            name="name"
            label={t('documentName')}
            value={name}
            onChange={setName}
            error={errors.name}
          />
          <TextField
            name="content"
            label={t('documentContent')}
            value={content}
            onChange={setContent}
            multiline
            error={tooLong ? 'DOCUMENTS_TOO_LONG' : errors.content}
            hint={t('charsLeft', { left: formatCount(left) })}
            counter={formatCount(length)}
          />
        </>
      )}
    </FormDialog>
  );
}
