'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { wordsOf, type PreviewMessage, type PreviewProvider } from './preview-timeline';
import { usePreviewPlayback } from './use-preview-playback';

const RAIL: Record<PreviewProvider, string> = {
  gemini: 'bg-provider-gemini',
  groq: 'bg-provider-groq',
  openrouter: 'bg-provider-openrouter',
};

function TypingDots() {
  return (
    <span data-typing className="inline-flex h-6 items-center gap-[5px]">
      {[0, 150, 300].map((delay) => (
        <i
          key={delay}
          className="bg-muted-foreground size-[7px] rounded-full motion-safe:animate-[typing-dot_1.1s_ease-in-out_infinite]"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

/** Decorative sample conversation (MASTER §Auth, §Motion). Hidden from assistive tech. */
export function AuthPreview() {
  const t = useTranslations('authPreview');
  const script = useMemo(() => t.raw('messages') as PreviewMessage[], [t]);
  const { shown, stage, words } = usePreviewPlayback(script);

  return (
    <div aria-hidden="true" className="flex w-full flex-col justify-center">
      <div
        data-stage={stage}
        className={cn(
          'bg-surface border-border shadow-float mx-auto h-[452px] w-full max-w-[620px] overflow-hidden rounded-[20px] border px-7 pt-7 pb-5 transition-opacity duration-[400ms] ease-out',
          stage === 'fade' && 'opacity-0',
        )}
      >
        {script.slice(0, shown).map((message, index) => {
          const isNewest = index === shown - 1;
          const enter = 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300';

          if (message.role === 'user') {
            return (
              <div key={index} data-role="user" className={cn('mb-[18px] flex justify-end', enter)}>
                <div className="bg-primary-tint rounded-lg px-4 py-2.5 text-[15px] leading-6">
                  {message.text}
                </div>
              </div>
            );
          }

          const thinking = isNewest && stage === 'thinking';
          const typing = isNewest && stage === 'typing';
          const text = typing ? wordsOf(message.text).slice(0, words).join(' ') : message.text;
          const metaVisible = !(isNewest && (stage === 'thinking' || stage === 'typing'));

          return (
            <div key={index} data-role="assistant" className={cn('mb-[18px] flex gap-3.5', enter)}>
              <div
                className={cn(
                  'w-[3px] flex-none rounded-sm',
                  RAIL[message.provider ?? 'gemini'],
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] leading-6">
                  {thinking ? <TypingDots /> : text}
                  {typing && (
                    <span className="bg-foreground ml-0.5 inline-block h-4 w-[7px] rounded-[1px] align-[-3px] opacity-70" />
                  )}
                </p>
                <div
                  className={cn(
                    'text-muted-foreground mt-0.5 text-xs transition-opacity duration-300',
                    metaVisible ? 'opacity-100' : 'opacity-0',
                  )}
                >
                  {message.model}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mx-auto mt-7 w-full max-w-[620px]">
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="text-muted-foreground mt-1.5 max-w-[460px] text-sm">{t('description')}</p>
      </div>
    </div>
  );
}
