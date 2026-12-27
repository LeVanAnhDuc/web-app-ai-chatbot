'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Appearance } from './mains/Appearance';
import { FileList } from './mains/FileList';
import { InstructionsForm } from './mains/InstructionsForm';
import { ShareList } from './mains/ShareList';
import { SkillList } from './mains/SkillList';
import { UsageView } from './mains/UsageView';

const LABELS = {
  appearance: 'settings.tabAppearance',
  instructions: 'settings.tabInstructions',
  skills: 'settings.tabSkills',
  files: 'files.title',
  shares: 'share.listTitle',
  usage: 'usage.title',
} as const;

/**
 * `/settings`: how the app looks; `?tab=` the account instructions, the skills, the files,
 * the shared links, the usage.
 * The shell links to them.
 */
export function SettingsView() {
  const t = useTranslations();
  const asked = useSearchParams().get('tab');
  const tab = asked && Object.hasOwn(LABELS, asked) ? (asked as keyof typeof LABELS) : 'appearance';
  // Loaded when first opened, then it stays, so an unsaved text survives a look elsewhere.
  const [opened, setOpened] = useState(tab === 'instructions');
  if (tab === 'instructions' && !opened) setOpened(true);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1120px] px-4 pt-5 pb-12 min-[700px]:px-6 min-[700px]:pt-7">
        <h1 className="mb-5 text-lg font-semibold">{t(LABELS[tab])}</h1>
        {tab === 'appearance' && <Appearance />}
        {opened && (
          <div hidden={tab !== 'instructions'}>
            <InstructionsForm />
          </div>
        )}
        {tab === 'skills' && <SkillList />}
        {tab === 'files' && <FileList />}
        {tab === 'shares' && <ShareList />}
        {tab === 'usage' && <UsageView />}
      </div>
    </div>
  );
}
