import type { DynamicToolUIPart } from 'ai';
import { documentOf, OFFICE_TOOLS_ID, type DocumentResult } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';
import { stepInfo } from './answerState';

/**
 * The Word and Excel files an answer made or changed, by the step that did it. Of a file that
 * was changed several times only the last one counts, with everything that was lost on the way.
 */
export function madeDocuments(message: ChatMessage): Map<DynamicToolUIPart, DocumentResult> {
  const last = new Map<string, { part: DynamicToolUIPart; result: DocumentResult }>();
  for (const part of message.parts) {
    if (part.type !== 'dynamic-tool' || part.state !== 'output-available') continue;
    // An app may give back anything, also what looks like one of our files.
    const result = stepInfo(part).pluginId === OFFICE_TOOLS_ID ? documentOf(part.output) : null;
    if (!result) continue;
    const losses = [
      ...new Set([...(last.get(result.fileId)?.result.losses ?? []), ...(result.losses ?? [])]),
    ];
    last.set(result.fileId, { part, result: { ...result, losses } });
  }
  return new Map([...last.values()].map(({ part, result }) => [part, result]));
}
