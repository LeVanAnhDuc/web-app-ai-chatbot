'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import type { ChatMessage } from '@/libs/chatTransport';
import { collectArtifacts, locateArtifact, type Artifact } from '../libs/artifacts';
import { usePageDrafts, type PageDraft } from './usePageDrafts';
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
type Choice = VersionRef | { answerId: string };

/**
 * Not its place in the list: earlier versions come in front when older messages are loaded, and
 * the user's own come in between once they are known.
 */
interface VersionRef {
  key: string;
  messageId: string;
  editId?: string;
  code: string;
}

function findVersion(artifacts: Artifact[], ref: VersionRef) {
  const isIt = (v: Artifact['versions'][number]) =>
    ref.editId === undefined
      ? v.editId === undefined && v.messageId === ref.messageId && v.code === ref.code
      : v.editId === ref.editId;
  for (const artifact of artifacts) {
    const version = artifact.versions.findIndex(isIt);
    if (version !== -1) return { artifact, version };
  }
  if (ref.editId !== undefined) return null;
  // Its code is still growing.
  const artifact = artifacts.find((a) => a.key === ref.key);
  const version = artifact?.versions.findLastIndex(
    (v) => v.editId === undefined && v.messageId === ref.messageId,
  );
  return artifact && version !== -1 ? { artifact, version: version! } : null;
}

const refTo = ({ key, versions }: Artifact, version: number): VersionRef => {
  const { messageId, editId, code } = versions[version]!;
  return { key, messageId, editId, code };
};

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
  let found: { artifact: Artifact; version: number } | null = null;
  if (choice && 'answerId' in choice) {
    const message = messages.find((m) => m.id === choice.answerId);
    const code = message && collectArtifacts([message])[0]?.versions[0]?.code;
    found = code === undefined ? null : locateArtifact(artifacts, code, choice.answerId);
  } else if (choice) {
    found = findVersion(artifacts, choice);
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

  const draft = shown && draftOf(shown.code);
  if (wide && last && live[0] && openedFor !== last.id) {
    setOpenedFor(last.id);
    // Never away from what the user is changing: the card in the answer leads there.
    if (draft === null) setChoice({ answerId: last.id });
  }

  return {
    wide,
    open,
    draft,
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
      const saved = await save({ messageId, after: last.id, key, code });
      setDraft(key, shown.code, null);
      setChoice({ key, messageId, editId: saved.id, code });
    },
    setVersion: (version: number) => found && setChoice(refTo(found.artifact, version)),
    close: () => setChoice(null),
    /** The unsaved changes that would have no page any more without the message and all after. */
    unsavedFrom: (messageId: string) => {
      const from = messages.findIndex((m) => m.id === messageId);
      const goes = new Set(messages.slice(from < 0 ? messages.length : from).map((m) => m.id));
      const versions = artifacts.flatMap((a) => a.versions);
      return drafts.filter(
        ({ base, code }) =>
          code !== base && versions.some((v) => v.code === base && goes.has(v.messageId)),
      );
    },
    dropDrafts: (gone: PageDraft[]) => {
      for (const { key, base } of gone) setDraft(key, base, null);
    },
    /** For the cards in the answers. */
    cards: useMemo(
      () => ({
        locate: (code: string, messageId?: string) => locateArtifact(artifacts, code, messageId),
        isWriting: (code: string) => locateArtifact(live, code) !== null,
        isUnsaved: (code: string) => drafts.some((d) => d.base === code && d.code !== code),
        show: (key: string, version: number) => {
          const artifact = artifacts.find((a) => a.key === key);
          if (artifact?.versions[version]) setChoice(refTo(artifact, version));
        },
      }),
      [artifacts, live, drafts],
    ),
  };
}
