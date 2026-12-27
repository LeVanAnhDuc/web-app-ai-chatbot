'use client';

import { LoaderCircleIcon, SquareIcon, Volume2Icon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { getReading, isReadingHeld, onReading, readAloud, stopReading } from '../../libs/readAloud';

/** "Đọc to" under an answer (FR-53): a press starts it, another one stops it. */
export function ReadAloudButton({ id, text }: { id: string; text: string }) {
  const t = useTranslations('chat.voice');
  const reading = useSyncExternalStore(onReading, getReading, () => null);
  const held = useSyncExternalStore(onReading, isReadingHeld, () => false);
  const mine = reading?.id === id ? reading : null;
  // An answer that left the screen is not read on.
  useEffect(
    () => () => {
      if (getReading()?.id === id) stopReading();
    },
    [id],
  );

  return (
    <>
      <button
        type="button"
        aria-label={t(mine ? 'stopReading' : 'read')}
        title={t(mine ? 'stopReading' : 'read')}
        disabled={held}
        onClick={() =>
          mine ? stopReading() : void readAloud(id, text, (problem) => toast.error(t(problem)))
        }
        className="hover:bg-accent inline-flex size-11 items-center justify-center rounded-md transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {!mine ? (
          <Volume2Icon aria-hidden="true" className="size-4" />
        ) : mine.preparing ? (
          <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <SquareIcon aria-hidden="true" className="text-primary size-4 fill-current" />
        )}
      </button>
      <span role="status" className="sr-only">
        {mine?.preparing && t('preparing')}
      </span>
    </>
  );
}
