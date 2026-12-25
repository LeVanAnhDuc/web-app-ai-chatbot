'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Tabs } from 'radix-ui';
import { useContext } from 'react';
import { createPortal } from 'react-dom';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { UsageView } from './mains/UsageView';
import { replaceUrl } from '@/hooks/useLeaveGuard';
import { InstructionsForm } from './mains/InstructionsForm';
import { SkillList } from './mains/SkillList';

const tabClass =
  'text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-primary focus-visible:outline-ring -mb-px h-11 rounded-t-sm border-b-2 border-transparent px-3.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2';

/** `/settings`: account instructions, the skills under `?tab=skills`, usage under `?tab=usage`. */
export function SettingsView() {
  const t = useTranslations('settings');
  const topBarSlot = useContext(TopBarSlotContext);
  const tUsage = useTranslations('usage');
  const asked = useSearchParams().get('tab');
  const tab = asked === 'skills' || asked === 'usage' ? asked : 'instructions';
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{t('title')}</span>,
          topBarSlot,
        )}
      <div className="mx-auto max-w-[760px] px-4 pt-5 pb-12 min-[700px]:px-6 min-[700px]:pt-8">
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        <Tabs.Root
          value={tab}
          // Not a navigation: useSearchParams follows the native call and nothing remounts.
          onValueChange={(next) =>
            replaceUrl(next === 'instructions' ? '/settings' : `/settings?tab=${next}`)
          }
        >
          <Tabs.List
            aria-label={t('title')}
            className="border-border mt-4 mb-5 flex gap-1 border-b"
          >
            <Tabs.Trigger value="instructions" className={tabClass}>
              {t('tabInstructions')}
            </Tabs.Trigger>
            <Tabs.Trigger value="skills" className={tabClass}>
              {t('tabSkills')}
            </Tabs.Trigger>
            <Tabs.Trigger value="usage" className={tabClass}>
              {tUsage('title')}
            </Tabs.Trigger>
          </Tabs.List>
          {/* Stays mounted, so an unsaved text survives a look at the skills. */}
          <Tabs.Content
            value="instructions"
            forceMount
            hidden={tab !== 'instructions'}
            tabIndex={-1}
          >
            <InstructionsForm />
          </Tabs.Content>
          <Tabs.Content value="skills" tabIndex={-1}>
            <SkillList />
          </Tabs.Content>
          <Tabs.Content value="usage" tabIndex={-1}>
            <UsageView />
          </Tabs.Content>
        </Tabs.Root>
      </div>
    </div>
  );
}
