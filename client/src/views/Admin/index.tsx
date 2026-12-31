'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { cn } from '@/libs/utils';
import { LimitsForm } from './mains/LimitsForm';
import { ModelSwitches } from './mains/ModelSwitches';
import { Overview } from './mains/Overview';
import { ProviderCards } from './mains/ProviderCards';
import { UsersTable } from './mains/UsersTable';

/** The first one is the default, at `/admin` without `?tab`. The shell links to them. */
const SECTIONS = [
  { id: 'overview', label: 'tabOverview', Panel: Overview },
  { id: 'providers', label: 'tabProviders', Panel: ProviderCards },
  { id: 'models', label: 'tabModels', Panel: ModelSwitches },
  { id: 'limits', label: 'tabLimits', Panel: LimitsForm },
  { id: 'users', label: 'tabUsers', Panel: UsersTable },
] as const;

/**
 * On a phone held sideways the accounts give up the title (the top bar has it) and most of the
 * spacing, so that the pager stays in view.
 */
const SHORT = {
  page: '[@media(max-height:500px)]:pt-1! [@media(max-height:500px)]:pb-1!',
  title: '[@media(max-height:500px)]:sr-only',
};

/** `/admin`: the overview; `?tab=` the providers' quotas, the models, the default limits, the accounts. */
export function AdminView() {
  const t = useTranslations('admin');
  const param = useSearchParams().get('tab');
  const { id: shown, label } = SECTIONS.find(({ id }) => id === param) ?? SECTIONS[0];
  // A section is loaded when first opened, then stays mounted so unsaved numbers survive.
  const [opened, setOpened] = useState<string[]>([shown]);
  if (!opened.includes(shown)) setOpened([...opened, shown]);
  // The accounts fill the height of the pane, where only their table scrolls. All they have to
  // keep is in the URL, which another section does not carry: they are only there while shown.
  const fill = shown === 'users';

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          'mx-auto max-w-[1280px] px-4 pt-5 min-[700px]:px-6 min-[700px]:pt-7',
          fill ? `flex h-full flex-col pb-3 ${SHORT.page}` : 'pb-6',
        )}
      >
        <h1 className={cn('mb-5 text-lg font-semibold', fill && SHORT.title)}>{t(label)}</h1>
        {SECTIONS.map(
          ({ id, Panel }) =>
            (id === 'users' ? fill : opened.includes(id)) && (
              <div
                key={id}
                hidden={id !== shown}
                className={cn(id === 'users' && 'flex min-h-0 flex-1 flex-col')}
              >
                <Panel />
              </div>
            ),
        )}
      </div>
    </div>
  );
}
