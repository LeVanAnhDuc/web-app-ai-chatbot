'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  cleanText,
  codePointLength,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
} from '@ai-chatbot/shared';
import type { ProjectDraft } from '@/requests/projects';
import { FormDialog, TextField } from '@/components/FormDialog';

/** The name and description of a project: creates one, or changes `project`. */
export function ProjectDialog({
  project,
  onSubmit,
  onClose,
}: {
  project?: ProjectDraft;
  onSubmit(draft: ProjectDraft): Promise<void>;
  onClose(): void;
}) {
  const t = useTranslations('projects');
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const draft = { name: cleanText(name), description: cleanText(description) };
  return (
    <FormDialog
      title={t(project ? 'edit' : 'create')}
      submitLabel={t(project ? 'save' : 'create')}
      validate={() => ({
        name:
          draft.name === ''
            ? 'REQUIRED'
            : codePointLength(draft.name) > PROJECT_NAME_MAX
              ? 'TEXT_TOO_LONG'
              : undefined,
        description:
          codePointLength(draft.description) > PROJECT_DESCRIPTION_MAX
            ? 'TEXT_TOO_LONG'
            : undefined,
      })}
      onSubmit={() => onSubmit(draft)}
      onClose={onClose}
    >
      {(errors) => (
        <>
          <TextField
            name="name"
            label={t('nameLabel')}
            value={name}
            onChange={setName}
            error={errors.name}
          />
          <TextField
            name="description"
            label={t('descriptionLabel')}
            value={description}
            onChange={setDescription}
            error={errors.description}
            hint={t('descriptionHint')}
          />
        </>
      )}
    </FormDialog>
  );
}
