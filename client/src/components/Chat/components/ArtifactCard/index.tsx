'use client';

import { AppWindowIcon, ImageIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ArtifactCards } from '../../libs/artifactCards';
import { newestEdit, type Artifact } from '../../libs/artifacts';

/** Stands in an answer for the code of a page, and opens it. */
export function ArtifactCard({
  artifact,
  version,
  writing,
  isUnsaved,
  visitor = false,
  onShow,
}: {
  artifact: Artifact;
  version: number;
  writing: boolean;
  isUnsaved: ArtifactCards['isUnsaved'];
  visitor?: boolean;
  onShow: ArtifactCards['show'];
}) {
  const t = useTranslations('chat.artifact');
  const Icon = artifact.kind === 'svg' ? ImageIcon : AppWindowIcon;
  const closed = artifact.versions[version]?.closed ?? false;
  // What the user made of this page goes on from here: that is what opens.
  const shown = newestEdit(artifact, version);
  const details = [
    t(artifact.kind),
    artifact.versions.length > 1 && t('version', { number: shown + 1 }),
    shown !== version && t(visitor ? 'byOwner' : 'byYou'),
    isUnsaved(artifact.key, artifact.versions[shown]!.code) && t('unsaved'),
    !closed && (writing ? t('writing') : t('cutOff')),
  ].filter(Boolean);

  return (
    <button
      type="button"
      onClick={() => onShow(artifact.key, shown)}
      className="bg-surface hover:bg-accent focus-visible:outline-ring my-3 flex w-full max-w-[420px] items-center gap-3 rounded-md border p-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="bg-primary-tint text-primary flex size-11 shrink-0 items-center justify-center rounded-sm">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">
          {artifact.title || t(`${artifact.kind}Untitled`)}
        </span>
        <span className="text-muted-foreground block text-xs">{details.join(' · ')}</span>
      </span>
    </button>
  );
}
