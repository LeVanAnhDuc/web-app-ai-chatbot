import type { ChatMessage } from '@/lib/chat-transport';
import { messageText } from '@/lib/message-text';
import { SkillChip } from './skill-chip';

/** Right-aligned tinted bubble, plain text (what the user typed is never rendered as markdown). */
export function UserMessage({ message }: { message: ChatMessage }) {
  const skillName = message.metadata?.skillName;
  return (
    <article
      data-role="user"
      className="bg-primary-tint ml-auto max-w-[80%] rounded-lg px-4 py-2 break-words whitespace-pre-wrap"
    >
      {skillName && (
        <>
          <SkillChip name={skillName} className="bg-surface" />{' '}
        </>
      )}
      <span>{messageText(message)}</span>
    </article>
  );
}
