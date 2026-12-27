'use client';

import { ChevronLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePackageText } from '@/hooks/usePackageText';
import Link from 'next/link';
import { useContext, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PluginSkillInfo, PluginToolInfo } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { PluginTile } from '@/components/PluginTile';
import { Tag } from '@/components/Tag';
import { buttonVariants } from '@/components/ui/button';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';

const ACCESS = { read: 'readOnly', write: 'canWrite', delete: 'canDelete' } as const;

/** The page of one app, before and after it is installed: its frame, name, skills, tools and states. */
export function PluginPage<T extends PluginToolInfo>({
  backHref,
  plugin,
  custom = false,
  gone,
  failed,
  onRetry,
  action,
  toolsTitle,
  toolControl,
  children,
  footer,
}: {
  backHref: string;
  /** Undefined until loaded. */
  plugin?: { name: string; host: string; about: string; skills: PluginSkillInfo[]; tools: T[] };
  /** The user added it by its address. */
  custom?: boolean;
  gone: boolean;
  failed: boolean;
  onRetry(): void;
  /** At the right of the name. */
  action?: ReactNode;
  /** The heading of the tools, unless they are only listed. */
  toolsTitle?: string;
  /** At the right of a tool. */
  toolControl?(tool: T): ReactNode;
  /** Between the description and the skills. */
  children?: ReactNode;
  /** Below everything else. */
  footer?: ReactNode;
}) {
  const t = useTranslations('plugins');
  const say = usePackageText();
  const topBarSlot = useContext(TopBarSlotContext);
  const skillsId = useId();
  const toolsId = useId();

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">
            {plugin && !gone ? (
              <>
                <span className="text-muted-foreground font-normal">{t('title')} / </span>
                {plugin.name}
              </>
            ) : (
              t('title')
            )}
          </span>,
          topBarSlot,
        )}
      {gone ? (
        <PluginGone />
      ) : (
        <div className="mx-auto w-full max-w-[760px] px-4 pt-3 pb-12 text-sm min-[700px]:px-6 min-[700px]:pt-6">
          <Link
            href={backHref}
            className="text-muted-foreground hover:bg-ghost-hover focus-visible:outline-ring mb-2 -ml-2 inline-flex min-h-11 items-center gap-2 rounded-md pr-3 pl-2 font-medium transition-colors duration-150 focus-visible:outline-2"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
            {t('title')}
          </Link>
          {plugin ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <PluginTile name={plugin.name} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h1 className="text-lg font-semibold wrap-anywhere">{plugin.name}</h1>
                      {custom && <Tag>{t('custom')}</Tag>}
                    </div>
                    {plugin.host && (
                      <p className="text-muted-foreground text-xs wrap-anywhere">{plugin.host}</p>
                    )}
                  </div>
                </div>
                {action}
              </div>
              {plugin.about && <p className="mt-4 break-words">{say(plugin.about)}</p>}
              {children}
              {plugin.skills.length > 0 && (
                <section aria-labelledby={skillsId} className="mt-7">
                  <h2 id={skillsId} className="mb-2.5 font-semibold">
                    {t('skills')}
                  </h2>
                  <ul className="border-border bg-surface divide-border divide-y rounded-md border">
                    {plugin.skills.map((skill) => (
                      <li
                        key={skill.id}
                        className="flex min-h-[60px] flex-col justify-center px-4 py-2"
                      >
                        <p className="font-medium wrap-anywhere">/{skill.id}</p>
                        <p className="text-muted-foreground text-xs break-words">
                          {say(skill.description)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {plugin.tools.length > 0 && (
                <section aria-labelledby={toolsId} className="mt-7">
                  <h2 id={toolsId} className="mb-2.5 font-semibold">
                    {toolsTitle ?? t('tools')}
                  </h2>
                  <ul className="border-border bg-surface divide-border divide-y rounded-md border">
                    {plugin.tools.map((tool) => (
                      <li
                        key={tool.name}
                        className="flex min-h-[60px] items-center gap-3 px-4 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium wrap-anywhere">{say(tool.label)}</p>
                          <p className="text-muted-foreground text-xs">
                            {t(tool.declaredReadOnly ? 'claimsReadOnly' : ACCESS[tool.access])}
                          </p>
                        </div>
                        {toolControl?.(tool)}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {footer}
            </>
          ) : (
            <LoadState failed={failed} message={t('oneLoadFailed')} onRetry={onRetry} />
          )}
        </div>
      )}
    </div>
  );
}

function PluginGone() {
  const t = useTranslations('plugins');
  return (
    <div className="flex flex-1 items-center justify-center p-[var(--space-lg)]">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-xl font-semibold">{t('goneTitle')}</h1>
        <p className="text-muted-foreground text-sm">{t('goneBody')}</p>
        <Link href="/plugins" className={buttonVariants({ size: 'lg' })}>
          {t('goneAction')}
        </Link>
      </div>
    </div>
  );
}
