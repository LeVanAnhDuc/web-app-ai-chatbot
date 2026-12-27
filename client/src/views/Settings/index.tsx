'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { InstructionsForm } from './mains/InstructionsForm';
import { SkillList } from './mains/SkillList';
import { UsageView } from './mains/UsageView';

/**
 * `/settings`: account instructions, the skills under `?tab=skills`, usage under `?tab=usage`.
 * The shell links to them.
 */
export function SettingsView() {
  const t = useTranslations();
  const asked = useSearchParams().get('tab');
  const tab = asked === 'skills' || asked === 'usage' ? asked : 'instructions';
  const label = {
    instructions: 'settings.tabInstructions',
    skills: 'settings.tabSkills',
    usage: 'usage.title',
  }[tab];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1120px] px-4 pt-5 pb-12 min-[700px]:px-6 min-[700px]:pt-7">
        <h1 className="mb-5 text-lg font-semibold">{t(label)}</h1>
        {/* Stays mounted, so an unsaved text survives a look at the skills. */}
        <div hidden={tab !== 'instructions'}>
          <InstructionsForm />
        </div>
        {tab === 'skills' && <SkillList />}
        {tab === 'usage' && <UsageView />}
      </div>
    </div>
  );
}
