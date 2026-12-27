'use client';

import { CheckIcon, LoaderCircleIcon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { VOICE_SECONDS_MAX } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import type { Recorder } from '../../hooks/useRecorder';

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Takes the place of the text in the composer while the user speaks. */
export function RecorderBar({ recorder }: { recorder: Recorder }) {
  const t = useTranslations('chat.voice');
  const { state, seconds, level } = recorder;
  const listening = state === 'listening';
  const cancel = useRef<HTMLButtonElement>(null);
  // "Xong", which had the focus, is gone: Escape must still get here.
  useEffect(() => {
    if (!listening) cancel.current?.focus();
  }, [listening]);
  return (
    <div
      role="group"
      aria-label={t('listening')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        recorder.cancel();
      }}
      className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-2"
    >
      {listening ? (
        <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center">
          <span
            className="bg-destructive size-2.5 rounded-full transition-transform duration-100 motion-reduce:transition-none"
            style={{ transform: `scale(${1 + level * 1.4})` }}
          />
        </span>
      ) : (
        <LoaderCircleIcon
          aria-hidden="true"
          className="text-primary size-5 shrink-0 animate-spin"
        />
      )}
      <span role="status" className="min-w-0 truncate">
        {t(listening ? 'listening' : 'writing')}
      </span>
      {listening && (
        <span className="text-muted-foreground shrink-0 text-sm tabular-nums">
          {t('time', { time: clock(seconds), max: clock(VOICE_SECONDS_MAX) })}
        </span>
      )}
      <span className="flex-1" />
      <Button
        ref={cancel}
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t('cancel')}
        title={t('cancel')}
        onClick={recorder.cancel}
        className="rounded-full"
      >
        <XIcon aria-hidden="true" className="size-5" />
      </Button>
      {listening && (
        <Button
          type="button"
          size="icon"
          autoFocus
          aria-label={t('done')}
          title={t('done')}
          onClick={recorder.finish}
          className="rounded-full"
        >
          <CheckIcon aria-hidden="true" className="size-5" />
        </Button>
      )}
    </div>
  );
}
