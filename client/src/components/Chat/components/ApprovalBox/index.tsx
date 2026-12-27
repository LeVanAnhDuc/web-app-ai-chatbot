'use client';

import type { DynamicToolUIPart } from 'ai';
import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePackageText } from '@/hooks/usePackageText';
import { useId, useState } from 'react';
import { PluginTile } from '@/components/PluginTile';
import { Tag } from '@/components/Tag';
import { Button } from '@/components/ui/button';
import { stepInfo } from '../../libs/answerState';
import { callTitle } from '../../libs/callTitle';
import { revealHidden, sentValues } from '../../libs/toolInput';
import { ToolData } from '../ToolData';

/** Characters shown of one value; the rest is in the exact data below. */
const VALUE_MAX = 300;

function cut(value: string): string {
  const letters = Array.from(value);
  return letters.length > VALUE_MAX ? `${letters.slice(0, VALUE_MAX).join('')}…` : value;
}

export interface ApprovalBoxProps {
  call: DynamicToolUIPart;
  /** More than one call waits: a choice stays open until all have one. */
  several: boolean;
  /** What the user chose so far. */
  choice?: boolean;
  onChoose(approved: boolean): void;
}

/**
 * What the AI wants to do in an app, for the user to allow or decline. The arguments come from
 * the model, so they are plain text and never markdown. Takes no focus: an Enter meant for the
 * composer must not allow anything.
 */
export function ApprovalBox({ call, several, choice, onChoose }: ApprovalBoxProps) {
  const t = useTranslations('chat');
  const say = usePackageText();
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const allId = useId();
  const { plugin, custom } = stepInfo(call);
  const values = sentValues(call.input);
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const button = (approved: boolean) => (
    <Button
      type="button"
      variant={approved ? 'default' : 'ghost'}
      aria-describedby={titleId}
      aria-pressed={several ? choice === approved : undefined}
      onClick={() => onChoose(approved)}
    >
      {several && choice === approved && <CheckIcon aria-hidden="true" />}
      {t(approved ? 'approval.allow' : 'approval.deny')}
    </Button>
  );

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="border-input grid max-w-[560px] grid-cols-[minmax(0,1fr)] gap-3 rounded-md border p-4 text-sm"
    >
      <div className="flex items-center gap-3">
        <PluginTile name={plugin ?? t('step.app')} size="sm" />
        <p id={titleId} className="min-w-0 font-medium wrap-anywhere">
          {callTitle(t, say, call)}
        </p>
        {custom && (
          <span className="ml-auto shrink-0">
            <Tag>{t('approval.custom')}</Tag>
          </span>
        )}
      </div>
      {values.length === 0 ? (
        <p className="text-muted-foreground">{t('step.nothing')}</p>
      ) : (
        <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,3fr)] gap-x-3 gap-y-1.5">
          {values.map(({ name, value }, i) => (
            <div key={i} className="contents">
              <dt className="text-muted-foreground wrap-anywhere">{name && revealHidden(name)}</dt>
              <dd className="wrap-anywhere whitespace-pre-wrap">{revealHidden(cut(value))}</dd>
            </div>
          ))}
        </dl>
      )}
      <div>
        <Button
          type="button"
          variant="ghost"
          aria-expanded={open}
          aria-controls={allId}
          onClick={() => setOpen(!open)}
          className="-ml-3 h-auto px-3 text-left whitespace-normal"
        >
          {t('approval.showAll')}
          <Chevron aria-hidden="true" />
        </Button>
        <div id={allId}>
          {open && (
            <div className="bg-background mt-1 rounded-md px-4 py-3">
              <ToolData title={t('approval.all')}>
                {revealHidden(JSON.stringify(call.input, null, 2) ?? '')}
              </ToolData>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {several && choice !== undefined && (
          <p className="text-muted-foreground grow text-xs">
            {t(choice ? 'approval.choseAllow' : 'approval.choseDeny')}
          </p>
        )}
        {button(false)}
        {button(true)}
      </div>
    </div>
  );
}
