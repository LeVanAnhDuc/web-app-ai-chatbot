'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import type { ChatMessage } from '@/libs/chatTransport';
import { collectArtifacts, locateArtifact, type Artifact } from '../libs/artifacts';
import { usePageDrafts } from './usePageDrafts';
import { usePageEdits } from './usePageEdits';

/** From here on a page is shown beside the chat instead of over it. */
const WIDE = '(min-width: 1024px)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

export function useIsWide(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(WIDE).matches ?? false,
    () => false,
  );
}

/**
 * What was asked for: a version of a page, or the page of an answer. That one has no lasting key
 * while it is written: the title, which is part of it, comes only after the first lines.
 */
type Choice = { key: string; version: number } | { messageId: string };

export interface OpenArtifact {
  artifact: Artifact;
  version: number;
  /** This version is being written right now. */
  writing: boolean;
}

/**
 * The pages of a conversation and the one that is open. `writing`: the last message is an answer
 * that is still coming in; beside the chat, its first page opens by itself, once per answer.
 * `stored`: the server has the conversation.
 */
export function useArtifacts(
  messages: ChatMessage[],
  writing: boolean,
  conversation: { id: string; stored: boolean },
) {
  const wide = useIsWide();
  const hasPages = useMemo(() => collectArtifacts(messages).length > 0, [messages]);
  const { edits, loading, failed, retry, save } = usePageEdits(
    conversation.id,
    conversation.stored && hasPages,
  );
  const artifacts = useMemo(() => collectArtifacts(messages, edits), [messages, edits]);
  const { drafts, draftOf, setDraft } = usePageDrafts(conversation.id);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  const last = messages.at(-1);
  const live = useMemo(
    () => (writing && last?.role === 'assistant' ? collectArtifacts([last]) : []),
    [writing, last],
  );
  if (wide && last && live[0] && openedFor !== last.id) {
    setOpenedFor(last.id);
    setChoice({ messageId: last.id });
  }

  let found: { artifact: Artifact; version: number } | null = null;
  if (choice && 'messageId' in choice) {
    const message = messages.find((m) => m.id === choice.messageId);
    const code = message && collectArtifacts([message])[0]?.versions[0]?.code;
    found = code === undefined ? null : locateArtifact(artifacts, code);
  } else if (choice) {
    const artifact = artifacts.find((a) => a.key === choice.key);
    found = artifact?.versions[choice.version] ? { artifact, version: choice.version } : null;
  }
  const code = found?.artifact.versions[found.version]?.code;
  const open: OpenArtifact | null = found && {
    ...found,
    writing: live.some((a) => a.versions.some((v) => v.code === code && !v.closed)),
  };

  const shown = found && {
    key: found.artifact.key,
    ...found.artifact.versions[found.version]!,
  };

  return {
    wide,
    open,
    draft: shown && draftOf(shown.key, shown.code),
    /** Null drops the draft. */
    setDraft: (code: string | null) => {
      if (shown) setDraft(shown.key, shown.code, code);
    },
    /** Whether the versions the user wrote before are known: they come before a new one. */
    editsLoading: loading,
    editsFailed: failed,
    retryEdits: retry,
    /** Stores the draft as the newest version and shows it. Throws `ApiError`. */
    saveDraft: async (code: string) => {
      if (!found || !shown || !last) return;
      const { key, messageId } = shown;
      await save({ messageId, after: last.id, key, code });
      setDraft(key, shown.code, null);
      setChoice({ key, version: found.artifact.versions.length });
    },
    setVersion: (version: number) => found && setChoice({ key: found.artifact.key, version }),
    close: () => setChoice(null),
    /** For the cards in the answers. */
    cards: useMemo(
      () => ({
        locate: (code: string) => locateArtifact(artifacts, code),
        isWriting: (code: string) => locateArtifact(live, code) !== null,
        isUnsaved: (key: string, code: string) =>
          drafts.some((d) => d.key === key && d.base === code && d.code !== code),
        show: (key: string, version: number) => setChoice({ key, version }),
      }),
      [artifacts, live, drafts],
    ),
  };
}
