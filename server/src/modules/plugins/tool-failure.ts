import type { ToolOutcome } from '@ai-chatbot/shared';

/**
 * The model is told `toString()` of what a tool throws: without a name that is the
 * message alone. `outcome` is recorded on the step.
 */
export class ToolFailure extends Error {
  override readonly name = '';

  constructor(
    message: string,
    readonly outcome?: ToolOutcome,
  ) {
    super(message);
  }
}
