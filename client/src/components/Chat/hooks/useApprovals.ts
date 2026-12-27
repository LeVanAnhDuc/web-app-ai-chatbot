'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { usePackageText } from '@/hooks/usePackageText';
import { useEffect, useState } from 'react';
import { answerVersion } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';
import { waitingCalls } from '../libs/answerState';
import { callTitle } from '../libs/callTitle';

/** By the id of the call: whether the user allows it. */
export type Decisions = ReadonlyMap<string, boolean>;

const NONE: Decisions = new Map();

/**
 * The calls the last answer waits with. Each choice is kept, and can change, until every call
 * has one; `onDecided` then gets all of them at once.
 */
export function useApprovals({
  answer,
  busy,
  onDecided,
}: {
  /** The last message. */
  answer: ChatMessage | undefined;
  /** An answer is being written: nothing can be decided. */
  busy: boolean;
  onDecided(decisions: Decisions): void;
}) {
  const t = useTranslations('chat');
  const say = usePackageText();
  const format = useFormatter();
  const calls = answer?.role === 'assistant' && !busy ? waitingCalls(answer) : [];
  const key = answer && calls.length > 0 ? `${answer.id} ${answerVersion(answer.parts)}` : null;

  const [made, setMade] = useState<{ key: string; choices: Decisions } | null>(null);
  const choices = made !== null && made.key === key ? made.choices : NONE;

  function choose(toolCallId: string, approved: boolean) {
    if (key === null) return;
    const next = new Map(choices).set(toolCallId, approved);
    if (!calls.every((call) => next.has(call.toolCallId))) {
      setMade({ key, choices: next });
      return;
    }
    // Should the request be refused, the boxes are back without a choice.
    setMade(null);
    onDecided(next);
  }

  // A live region is only read when it changes after it is there: a page that opens on a
  // waiting answer has to add the text later.
  const [announced, setAnnounced] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(key), 0);
    return () => clearTimeout(timer);
  }, [key]);

  return {
    waits: key !== null,
    choices,
    choose,
    /** For a live region: what waits, or nothing. */
    notice:
      key !== null && announced === key
        ? t('approval.notice', { calls: format.list(calls.map((call) => callTitle(t, say, call))) })
        : '',
  };
}

export type Approvals = Pick<ReturnType<typeof useApprovals>, 'choices' | 'choose'>;
