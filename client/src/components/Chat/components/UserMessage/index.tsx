'use client';

import { CheckIcon, CopyIcon, PencilIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import type { AttachmentInfo } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';
import { messageText } from '../../libs/messageText';
import { EditMessage } from '../EditMessage';
import { MessageFiles } from '../MessageFiles';
import { SkillChip } from '../SkillChip';
import { useCopy } from '../../hooks/useCopy';

const ACTION =
  'hover:bg-accent inline-flex size-11 items-center justify-center rounded-md transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40';

export interface UserMessageProps {
  message: ChatMessage;
  canEdit: boolean;
  /** Set while this message is being edited. */
  editing: {
    text: string;
    skillName: string | null;
    files: AttachmentInfo[];
    laterCount: number;
    laterWrites: boolean;
    disabled: boolean;
  } | null;
  onEdit(): void;
  onCancelEdit(): void;
  onSubmitEdit(text: string, keepSkill: boolean, files: AttachmentInfo[]): void;
}

/** Right-aligned tinted bubble, plain text (what the user typed is never rendered as markdown). */
export function UserMessage({
  message,
  canEdit,
  editing,
  onEdit,
  onCancelEdit,
  onSubmitEdit,
}: UserMessageProps) {
  const t = useTranslations('chat');
  const { copied, copy } = useCopy();
  const editButton = useRef<HTMLButtonElement | null>(null);
  // Only a cancel gives focus back: the edit also closes when something else is sent.
  const cancelled = useRef(false);
  const isEditing = editing !== null;
  useEffect(() => {
    if (isEditing || !cancelled.current) return;
    cancelled.current = false;
    editButton.current?.focus();
  }, [isEditing]);

  const text = messageText(message);
  const skillName = message.metadata?.skillName;
  if (editing) {
    return (
      <EditMessage
        initial={editing.text}
        skillName={editing.skillName}
        files={editing.files}
        laterCount={editing.laterCount}
        laterWrites={editing.laterWrites}
        disabled={editing.disabled}
        onCancel={() => {
          cancelled.current = true;
          onCancelEdit();
        }}
        onSubmit={onSubmitEdit}
      />
    );
  }

  const files = message.metadata?.attachments ?? [];
  const CopyIcon_ = copied ? CheckIcon : CopyIcon;
  return (
    <div className="group -mb-4 flex flex-col items-end gap-0.5">
      {files.length > 0 && (
        <div className="mb-1.5 flex w-full justify-end">
          <MessageFiles files={files} />
        </div>
      )}
      <article
        data-role="user"
        data-message-id={message.id}
        tabIndex={-1}
        className="bg-primary-tint max-w-[80%] rounded-lg px-4 py-2 break-words whitespace-pre-wrap"
      >
        {skillName && (
          <>
            <SkillChip name={skillName} className="bg-surface" />{' '}
          </>
        )}
        <span>{text}</span>
      </article>
      {/* Hidden with opacity, so showing the buttons moves nothing and they stay focusable. */}
      <div className="text-muted-foreground flex opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
        <button
          type="button"
          aria-label={copied ? t('copied') : t('copy')}
          onClick={() => copy(text)}
          className={ACTION}
        >
          <CopyIcon_ aria-hidden="true" className="size-4" />
        </button>
        <button
          ref={editButton}
          type="button"
          aria-label={t('edit')}
          disabled={!canEdit}
          onClick={onEdit}
          className={ACTION}
        >
          <PencilIcon aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
