import type { MockLanguageModelV4 } from 'ai/test';
import { PAGES_PROMPT } from '../../src/modules/chat/system-prompt.js';

type Prompt = MockLanguageModelV4['doStreamCalls'][number]['prompt'];

/**
 * What a model was given without how to write a page, which leads every system prompt:
 * no system message is left when it was all there was. Fails when it is missing.
 */
export function ownPrompt(prompt: Prompt): Prompt {
  const [first, ...rest] = prompt;
  if (first?.role !== 'system' || !first.content.startsWith(PAGES_PROMPT)) {
    throw new Error('the system prompt does not say how to write a page');
  }
  const content = first.content.slice(PAGES_PROMPT.length).trimStart();
  return content ? [{ ...first, content }, ...rest] : rest;
}
