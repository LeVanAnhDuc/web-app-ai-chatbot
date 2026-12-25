import { codePointLength } from '@ai-chatbot/shared';

/**
 * Tokens of a text the provider did not count for us. Vietnamese takes more
 * tokens than English, hence 3 characters a token and not the usual 4.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(codePointLength(text) / 3);
}
