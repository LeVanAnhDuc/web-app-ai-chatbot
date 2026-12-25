'use client';

import type { DynamicToolUIPart } from 'ai';
import {
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  CircleXIcon,
  ClockIcon,
  LoaderCircleIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { cn } from '@/libs/utils';
import { isWaiting, mayHaveWritten, stepInfo } from '../../libs/answerState';
import { asText, sentValues } from '../../libs/toolInput';
import { ToolData } from '../ToolData';

const ICONS = {
  running: LoaderCircleIcon,
  waiting: ClockIcon,
  done: CheckIcon,
  allowed: CheckIcon,
  failed: CircleAlertIcon,
  denied: CircleXIcon,
  blocked: BanIcon,
  unknown: CircleHelpIcon,
};
type StepState = keyof typeof ICONS;

/** `streaming`: the answer is still being written. One that ended leaves nothing running. */
export function stepState(part: DynamicToolUIPart, streaming: boolean): StepState {
  const { outcome, approved } = stepInfo(part);
  if (part.state === 'output-available') return approved ? 'allowed' : 'done';
  if (outcome === 'denied' || outcome === 'blocked' || outcome === 'unknown') return outcome;
  // Once its answer is no longer the last one, the user went on without deciding.
  if (isWaiting(part)) return streaming ? 'waiting' : 'denied';
  if (streaming && part.state !== 'output-error') return 'running';
  return mayHaveWritten(part) ? 'unknown' : 'failed';
}

/** The app was not asked, or not yet. */
const NOT_SENT: ReadonlySet<StepState> = new Set(['waiting', 'denied', 'blocked']);

/**
 * One use of an app inside an answer: a row that opens to what was sent and received, both as
 * plain text. Not a live region: an answer may have many steps.
 */
export function ToolStep({ part, streaming }: { part: DynamicToolUIPart; streaming: boolean }) {
  const t = useTranslations('chat');
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const state = stepState(part, streaming);
  const info = stepInfo(part);
  const notSent = NOT_SENT.has(state);
  const words = [info.label, state === 'done' ? null : t(`step.${state}`)].filter(Boolean);
  const sent = sentValues(part.input).map(({ name, value }) =>
    name ? `${name}: ${value}` : value,
  );
  const Icon = ICONS[state];
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;

  return (
    <div className="text-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen(!open)}
        className="text-muted-foreground hover:bg-accent focus-visible:outline-ring flex min-h-11 w-full items-center gap-2 rounded-sm px-1 text-left transition-colors duration-150 focus-visible:outline-2"
      >
        <Icon
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0',
            state === 'running' && 'animate-spin motion-reduce:animate-none',
          )}
        />
        <span className="min-w-0 wrap-anywhere">
          <span className="text-foreground font-medium">{info.plugin ?? t('step.app')}</span>
          {words.map((word) => ` · ${word}`)}
        </span>
        <Chevron aria-hidden="true" className="ml-auto size-4 shrink-0" />
      </button>
      <div id={detailsId}>
        {open && (
          <div className="bg-background grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-md px-4 py-3">
            <ToolData title={t(notSent ? 'step.notSent' : 'step.sent')}>
              {sent.length === 0 ? t('step.nothing') : sent.map((line, i) => <p key={i}>{line}</p>)}
            </ToolData>
            {state !== 'running' && !notSent && (
              // The error of a failed step is English and written for the model.
              <ToolData title={t('step.received')}>
                {part.state === 'output-available'
                  ? asText(part.output) || t('step.nothing')
                  : t('step.noResult')}
              </ToolData>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
