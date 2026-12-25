'use client';

import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/libs/utils';
import { wordsOf, type PreviewMessage, type PreviewProvider } from '../../libs/previewTimeline';
import { usePreviewPlayback } from '../../hooks/usePreviewPlayback';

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

type AssistantRowProps = {
  className: string;
  railClass: string;
  /** thinking or typing: the rail is sized to the reply and grows with it. */
  live: boolean;
  thinking: boolean;
  /** changes whenever the reply text changes, so the rail is re-measured. */
  measureKey: string;
  model: string | undefined;
  metaVisible: boolean;
  children: ReactNode;
};

/** The provider rail starts one line tall and grows with the streamed reply (mockup v5). */
function AssistantRow({
  className,
  railClass,
  live,
  thinking,
  measureKey,
  model,
  metaVisible,
  children,
}: AssistantRowProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const rail = railRef.current;
    const body = bodyRef.current;
    if (!rail || !body) return;
    // '' hands the height back to the flex row once the reply is complete.
    rail.style.height = !live ? '' : thinking ? '24px' : `${body.offsetHeight}px`;
  }, [live, thinking, measureKey]);

  return (
    <div data-role="assistant" className={cn('mb-[18px] flex gap-3.5', className)}>
      <div
        ref={railRef}
        className={cn(
          'w-[3px] flex-none rounded-sm motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-linear',
          railClass,
        )}
      />
      <div ref={bodyRef} className="min-w-0 flex-1">
        <p className="text-[15px] leading-6">{children}</p>
        <div
          className={cn(
            'text-muted-foreground mt-0.5 text-xs transition-opacity duration-300',
            metaVisible ? 'opacity-100' : 'opacity-0',
          )}
        >
          {model}
        </div>
      </div>
    </div>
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
          const enter =
            'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300';

          if (message.role === 'user') {
            return (
              <div key={index} data-role="user" className={cn('mb-[18px] flex justify-end', enter)}>
                <div className="bg-primary-tint max-w-[80%] rounded-lg px-4 py-2.5 text-[15px] leading-6">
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
            <AssistantRow
              key={index}
              className={enter}
              railClass={RAIL[message.provider ?? 'gemini']}
              live={thinking || typing}
              thinking={thinking}
              measureKey={text}
              model={message.model}
              metaVisible={metaVisible}
            >
              {thinking ? <TypingDots /> : text}
              {typing && (
                <span className="bg-foreground ml-0.5 inline-block h-4 w-[7px] rounded-[1px] align-[-3px] opacity-70" />
              )}
            </AssistantRow>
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
