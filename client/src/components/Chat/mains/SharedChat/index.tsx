'use client';

import { DownloadIcon, PaperclipIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import type { AttachmentInfo, SharedContent, SharedMessage } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';
import { saveBlob } from '@/libs/saveBlob';
import { getSharedFile, sharedFileUrl } from '@/requests/shares';
import { ArtifactFrame } from '../../components/ArtifactPanel';
import { ArtifactView } from '../../components/ArtifactView';
import { Rail } from '../../components/AssistantMessage';
import { FIRST_SCREEN } from '../../components/DevicePreview';
import { Markdown } from '../../components/Markdown';
import { useIsWide } from '../../hooks/useArtifacts';
import {
  AnswerIdContext,
  ArtifactCardsContext,
  type ArtifactCards,
} from '../../libs/artifactCards';
import { collectArtifacts, locateArtifact } from '../../libs/artifacts';

type Chat = Extract<SharedContent, { kind: 'chat' }>;

/** A chat behind a link: to read, with its pages to open, and nothing to do. */
export function SharedChat({ token, chat }: { token: string; chat: Chat }) {
  const t = useTranslations('share');
  const wide = useIsWide();
  const [choice, setChoice] = useState<{ key: string; version: number } | null>(null);
  const [screen, setScreen] = useState(FIRST_SCREEN);
  const artifacts = useMemo(
    () =>
      collectArtifacts(
        chat.messages.map(({ id, role, text }): ChatMessage => ({
          id,
          role,
          parts: [{ type: 'text', text }],
        })),
        chat.edits,
      ),
    [chat],
  );
  const cards = useMemo<ArtifactCards>(
    () => ({
      locate: (code, messageId) => locateArtifact(artifacts, code, messageId),
      isWriting: () => false,
      isUnsaved: () => false,
      show: (key, version) => setChoice({ key, version }),
      visitor: true,
    }),
    [artifacts],
  );
  const open = choice && artifacts.find((a) => a.key === choice.key);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <ArtifactCardsContext value={cards}>
          <section
            aria-label={t('messages')}
            className="mx-auto flex max-w-[760px] flex-col gap-6 px-4 py-6"
          >
            {chat.cut && <p className="text-muted-foreground text-center text-sm">{t('cut')}</p>}
            {chat.messages.map((message) => (
              <Message key={message.id} token={token} message={message} />
            ))}
          </section>
        </ArtifactCardsContext>
      </div>
      {open && (
        <ArtifactFrame
          title={open.title}
          kind={open.kind}
          wide={wide}
          onClose={() => setChoice(null)}
        >
          <ArtifactView
            key={open.key}
            artifact={open}
            version={choice.version}
            writing={false}
            editedBy="byOwner"
            onVersion={(version) => setChoice({ key: open.key, version })}
            onClose={() => setChoice(null)}
            screen={screen}
            onScreen={setScreen}
          />
        </ArtifactFrame>
      )}
    </div>
  );
}

function Message({ token, message }: { token: string; message: SharedMessage }) {
  const t = useTranslations('share');
  if (message.role === 'assistant') {
    return (
      <article data-role="assistant" className="relative pl-4">
        <Rail provider={message.provider} streaming={false} />
        <AnswerIdContext value={message.id}>
          <Markdown text={message.text} />
        </AnswerIdContext>
        <p className="text-muted-foreground mt-2 text-xs">
          {[message.model, message.unfinished && t('unfinished')].filter(Boolean).join(' · ')}
        </p>
      </article>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1.5">
      {message.files.length > 0 && (
        <ul className="flex max-w-[80%] flex-wrap justify-end gap-2">
          {message.files.map((file) => (
            <li key={file.id} className="max-w-full min-w-0">
              <SharedFile token={token} file={file} />
            </li>
          ))}
        </ul>
      )}
      {message.text && (
        <article
          data-role="user"
          className="bg-primary-tint max-w-[80%] rounded-lg px-4 py-2 break-words whitespace-pre-wrap"
        >
          {message.text}
        </article>
      )}
      {message.hidden > 0 && (
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <PaperclipIcon aria-hidden="true" className="size-3.5" />
          {t('hidden', { count: message.hidden })}
        </p>
      )}
    </div>
  );
}

function SharedFile({ token, file: { id, name, kind } }: { token: string; file: AttachmentInfo }) {
  const t = useTranslations('share');
  const [failed, setFailed] = useState(false);

  async function download() {
    setFailed(false);
    try {
      saveBlob(await getSharedFile(token, id), name);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={t('download', { name })}
        onClick={() => void download()}
        className="border-border bg-surface hover:bg-accent focus-visible:outline-ring block max-w-full overflow-hidden rounded-lg border text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {kind === 'image' ? (
          // Not for next/image: that would keep a copy after the link is turned off.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={sharedFileUrl(token, id)}
            alt={name}
            className="max-h-72 max-w-full object-contain"
          />
        ) : (
          <span className="flex min-h-11 max-w-[260px] items-center gap-2 px-3">
            <DownloadIcon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
            <span className="truncate">{name}</span>
          </span>
        )}
      </button>
      {failed && (
        <p role="alert" className="text-destructive mt-1 text-xs">
          {t('fileFailed')}
        </p>
      )}
    </>
  );
}
