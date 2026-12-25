'use client';

import type { DynamicToolUIPart } from 'ai';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import type { ToolStepInfo } from '@ai-chatbot/shared';
import { cn } from '@/libs/utils';

type StepState = 'running' | 'done' | 'failed';

const ICONS = { running: LoaderCircleIcon, done: CheckIcon, failed: CircleAlertIcon };

/** `streaming`: the answer is still being written. One that ended leaves nothing running. */
export function stepState(part: DynamicToolUIPart, streaming: boolean): StepState {
  if (part.state === 'output-available') return 'done';
  return streaming && part.state !== 'output-error' ? 'running' : 'failed';
}

const asText = (value: unknown) =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? '');

/**
 * One use of an app inside an answer: a row that opens to what was sent and received, both as
 * plain text. Not a live region: an answer may have many steps.
 */
export function ToolStep({ part, streaming }: { part: DynamicToolUIPart; streaming: boolean }) {
  const t = useTranslations('chat');
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const sentId = useId();
  const receivedId = useId();
  const state = stepState(part, streaming);
  // Missing when the model asked for a tool that does not exist.
  const info = part.toolMetadata as Partial<ToolStepInfo> | undefined;
  const words = [info?.label, state === 'done' ? null : t(`step.${state}`)].filter(Boolean);
  const sent = typeof part.input === 'object' && part.input ? Object.entries(part.input) : [];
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
          <span className="text-foreground font-medium">{info?.plugin ?? t('step.app')}</span>
          {words.map((word) => ` · ${word}`)}
        </span>
        <Chevron aria-hidden="true" className="ml-auto size-4 shrink-0" />
      </button>
      <div id={detailsId}>
        {open && (
          <div className="bg-background grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-md px-4 py-3">
            <div role="group" aria-labelledby={sentId}>
              <p id={sentId} className="text-muted-foreground text-xs">
                {t('step.sent')}
              </p>
              {sent.length === 0 && <p>{t('step.nothing')}</p>}
              {sent.map(([name, value]) => (
                <p key={name} className="wrap-anywhere whitespace-pre-wrap">
                  {`${name}: ${asText(value)}`}
                </p>
              ))}
            </div>
            {state !== 'running' && (
              <div>
                <p id={receivedId} className="text-muted-foreground text-xs">
                  {t('step.received')}
                </p>
                {/* The error of a failed step is English and written for the model. */}
                <div
                  role="group"
                  aria-labelledby={receivedId}
                  tabIndex={0}
                  className="focus-visible:outline-ring max-h-60 overflow-y-auto rounded-sm wrap-anywhere whitespace-pre-wrap focus-visible:outline-2"
                >
                  {part.state === 'output-available'
                    ? asText(part.output) || t('step.nothing')
                    : t('step.noResult')}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
