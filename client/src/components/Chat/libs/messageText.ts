import type { DynamicToolUIPart } from 'ai';
import { partsText } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';

/** The text of a message, as the server counts and stores it: never what an app was sent or gave. */
export function messageText(message: ChatMessage): string {
  return partsText(message.parts);
}

export type AnswerBlock =
  { kind: 'text'; text: string } | { kind: 'tool'; part: DynamicToolUIPart };

/** An answer as it is shown: runs of text and the uses of an app, in the order they came. */
export function answerBlocks(message: ChatMessage): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];
  let run: { kind: 'text'; text: string } | null = null;
  for (const part of message.parts) {
    if (part.type !== 'text') {
      run = null;
      if (part.type === 'dynamic-tool') blocks.push({ kind: 'tool', part });
    } else if (run) {
      run.text += part.text;
    } else {
      run = { kind: 'text', text: part.text };
      blocks.push(run);
    }
  }
  return blocks.filter((block) => block.kind === 'tool' || block.text.trim() !== '');
}
