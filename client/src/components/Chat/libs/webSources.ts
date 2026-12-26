import { WEB_TOOLS_ID, webPages, type WebPage } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';
import { stepInfo } from './answerState';
import { messageText } from './messageText';

/** Shown when the answer links to none of the pages it was given. */
const UNCITED_MAX = 5;

/** Whether the text holds the address itself and not a longer one. */
function names(text: string, url: string): boolean {
  for (let at = text.indexOf(url); at !== -1; at = text.indexOf(url, at + 1)) {
    if (!/[\w/?#&=%-]/.test(text[at + url.length] ?? '')) return true;
  }
  return false;
}

/** The pages an answer rests on: those it links to, or else the first it was given (FR-35). */
export function webSources(message: ChatMessage): WebPage[] {
  const found = new Map<string, WebPage>();
  for (const part of message.parts) {
    if (part.type !== 'dynamic-tool' || part.state !== 'output-available') continue;
    if (stepInfo(part).pluginId !== WEB_TOOLS_ID || typeof part.output !== 'string') continue;
    for (const page of webPages(part.output)) {
      if (!found.has(page.url)) found.set(page.url, page);
    }
  }
  if (found.size === 0) return [];
  const pages = [...found.values()];
  const text = messageText(message);
  const cited = pages.filter((page) => names(text, page.url));
  return cited.length > 0 ? cited : pages.slice(0, UNCITED_MAX);
}
