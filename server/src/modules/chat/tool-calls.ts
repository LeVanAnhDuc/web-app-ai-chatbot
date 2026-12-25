import type { TextStreamPart, ToolSet } from 'ai';
import type { ToolStepInfo } from '@ai-chatbot/shared';
import { ToolFailure } from '../plugins/tool-failure.js';
import {
  endCall,
  isToolPart,
  NOT_RUN,
  recordTool,
  storableText,
  UNCERTAIN,
  UNFINISHED,
  withOutcome,
} from './answer-parts.js';
import type { AnswerPart, ToolPart } from './answer-parts.js';

/** Calls of one answer that reach an app; one step can ask for any number. */
export const TOOL_CALLS = 16;
export const OVER_LIMIT =
  `The limit of ${TOOL_CALLS} tool calls in one answer was reached. ` +
  'Answer with what you have.';

/** Ends a call that `record` has already settled: nothing more to say about it. */
const REPEATED = new ToolFailure(NOT_RUN);

/** An answer that failed on our side, not at the provider. */
export class AnswerFailure extends Error {}

/** Abort reason when an answer could not be stored before a write. */
export const STORE_FAILED = new AnswerFailure('the answer was not stored');

type ToolCallEvent = Extract<TextStreamPart<ToolSet>, { type: 'tool-call' }>;
type ToolEndEvent = Extract<
  TextStreamPart<ToolSet>,
  { type: 'tool-result' | 'tool-error' }
>;

interface Call {
  /** The model call it came from. */
  step: number;
  /** Its place in the parts. */
  at: number;
  id: string;
  name: string;
  /** The model sent something that cannot be run. */
  invalid: boolean;
  /** Only runs once the user agrees. */
  asks: boolean;
  /** The user has blocked the tool: it fails without reaching the app. */
  blocked: boolean;
  /** Not known to be harmless: running it unnoticed does harm. */
  writes: boolean;
  /** The id was used before in the step: the user sees one call, so only one runs. */
  repeated: boolean;
  /** Taken by the tool that runs it. */
  claimed: boolean;
  /** From here on the app may have got it. */
  started: boolean;
}

/** Whether a settled call counts for the limit. */
export function reachedApp(part: AnswerPart): boolean {
  if (!isToolPart(part)) return false;
  if (part.state === 'output-available') return true;
  if (part.state !== 'output-error') return false;
  const { outcome } = (part.toolMetadata ?? {}) as Partial<ToolStepInfo>;
  return outcome
    ? outcome === 'unknown'
    : part.errorText !== NOT_RUN && part.errorText !== OVER_LIMIT;
}

/**
 * The tool calls of one answer: which of them run, and what became of those without
 * a result. `parts` is the answer as its reader records it, resumed parts included.
 */
export class ToolCalls {
  /** What the model call is given in place of the original tools. */
  readonly tools: ToolSet;
  private readonly calls: Call[] = [];
  private reached: number;
  private reachedBefore: number;
  private step = -1;
  /** Calls the model has made; the reader may not have seen all of them yet. */
  private made = 0;
  private caughtUp = Promise.resolve();
  private onCaughtUp: () => void = () => undefined;
  /** Writes are stored one after another. */
  private storing: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly original: ToolSet,
    private readonly parts: AnswerPart[],
    private readonly opts: {
      abort: AbortController;
      /** Resolves when `abort` fires: from then on nobody reads the stream. */
      aborted: Promise<unknown>;
      beforeWrite?: (parts: AnswerPart[]) => Promise<void>;
    },
  ) {
    this.reached = this.reachedBefore = parts.filter(reachedApp).length;
    this.tools = Object.fromEntries(
      Object.entries(original).map(([name, tool]) => {
        const { execute } = tool;
        if (!execute) return [name, tool];
        const guarded: typeof execute = (input, options) =>
          this.run(name, options.toolCallId, () => execute(input, options));
        return [name, { ...tool, execute: guarded }];
      }),
    ) as ToolSet;
  }

  /**
   * A model call begins. True when it has to conclude: a call that asks cannot be
   * told of the limit, it would end the answer without a word.
   */
  nextStep(): boolean {
    this.step++;
    this.reachedBefore = this.reached;
    return (
      this.reached >= TOOL_CALLS &&
      Object.values(this.original).some((tool) => !tool.execute)
    );
  }

  /** The model call ended with `count` tool calls; those that may run start now. */
  callsMade(count: number): void {
    this.made += count;
    if (this.calls.length >= this.made) return;
    this.caughtUp = new Promise((resolve) => (this.onCaughtUp = resolve));
  }

  /**
   * Records a call of the model call `step`. Undefined for one the browser must not
   * hear of: it would take the place of the call with the same id.
   */
  record(event: ToolCallEvent, step: number): ToolPart | undefined {
    const { toolCallId: id, toolName: name } = event;
    const tool = Object.hasOwn(this.original, name)
      ? this.original[name]
      : undefined;
    const { access, outcome } = (tool?.metadata ?? {}) as Partial<ToolStepInfo>;
    const invalid = event.invalid === true;
    const asks = !invalid && tool !== undefined && !tool.execute;
    const blocked = outcome === 'blocked';
    const writes = tool !== undefined && access !== 'read' && !blocked;
    const repeated = this.calls.some((c) => c.step === step && c.id === id);
    const part = recordTool(this.parts, event)!;
    const at = this.parts.length - 1;
    this.calls.push({
      step,
      at,
      id,
      name,
      invalid,
      asks,
      blocked,
      writes,
      repeated,
      claimed: false,
      started: false,
    });
    if (repeated) this.parts[at] = endCall(part, NOT_RUN);
    if (this.calls.length >= this.made) this.onCaughtUp();
    return repeated ? undefined : part;
  }

  /** Records how a call ended; undefined when that says nothing new. */
  recordEnd(event: ToolEndEvent): ToolPart | undefined {
    if (event.type === 'tool-error') {
      if (event.error === REPEATED) return undefined;
      // The error of a broken call comes right after it, before any tool runs.
      const last = this.calls.at(-1);
      if (last?.repeated && last.invalid && !last.claimed) {
        last.claimed = true;
        return undefined;
      }
    }
    return recordTool(this.parts, event);
  }

  /**
   * No call starts any more. Resolves when nothing is being stored: a snapshot that
   * lands after the end of the answer would take its place.
   */
  close(): Promise<void> {
    this.closed = true;
    return this.storing;
  }

  private assertOpen(): void {
    this.opts.abort.signal.throwIfAborted();
    if (this.closed) throw new ToolFailure(NOT_RUN);
  }

  /**
   * The answer is over: a call without a result will not get one. Returns those.
   * `cutOff`: a stop or a timeout ended it. `waits`: the model call ended well, so
   * the calls that ask now wait for the user, as many as the limit still allows.
   */
  settle({ cutOff, waits }: { cutOff: boolean; waits: boolean }): ToolPart[] {
    let room = TOOL_CALLS - this.reached;
    return this.open().map((call) => {
      let ended = this.ended(call, cutOff);
      if (call.asks && waits) {
        const part = this.parts[call.at] as ToolPart;
        ended =
          room-- > 0 ? withOutcome(part, 'waiting') : endCall(part, OVER_LIMIT);
      }
      this.parts[call.at] = ended;
      return ended;
    });
  }

  /**
   * A call that asks repeated an id, so it can neither wait nor tell the model: the
   * SDK ends the answer there. When nothing else waits it is left unfinished.
   */
  get brokenOff(): boolean {
    return this.calls.some((call) => call.asks && call.repeated);
  }

  private open(): Call[] {
    return this.calls.filter(
      ({ at }) =>
        (this.parts[at] as ToolPart | undefined)?.state === 'input-available',
    );
  }

  /** A call as it is left behind when nothing more is heard of it. */
  private ended(call: Call, cutOff: boolean): ToolPart {
    const part = this.parts[call.at] as ToolPart;
    if (call.writes && call.started) return endCall(part, UNCERTAIN, 'unknown');
    const mayHaveRun = cutOff && !call.asks && !call.writes && !call.blocked;
    return endCall(part, mayHaveRun ? UNFINISHED : NOT_RUN);
  }

  /** What is left if the process dies while `starting` runs. */
  private snapshot(starting: Call): AnswerPart[] {
    const parts = this.parts.map((part) =>
      part.type === 'text'
        ? { ...part, text: storableText(part.text) }
        : { ...part },
    );
    for (const call of this.open()) {
      parts[call.at] = this.ended(
        call === starting ? { ...call, started: true } : call,
        true,
      );
    }
    return parts;
  }

  private async run(
    name: string,
    id: string,
    execute: () => unknown,
  ): Promise<unknown> {
    // The SDK starts a tool possibly before the reader has seen its call.
    await Promise.race([this.caughtUp, this.opts.aborted]);
    this.assertOpen();
    const call = this.calls.find(
      (c) =>
        c.step === this.step &&
        c.id === id &&
        c.name === name &&
        !c.invalid &&
        !c.claimed,
    );
    if (!call) throw new ToolFailure(NOT_RUN);
    call.claimed = true;
    if (call.repeated) throw REPEATED;
    // Counted before anything else is awaited: the calls of a step run together.
    if (this.reached + this.keptForAsking() >= TOOL_CALLS) {
      throw new ToolFailure(OVER_LIMIT);
    }
    this.reached++;
    try {
      if (call.writes) await this.store(call);
      call.started = true;
      return await execute();
    } catch (error) {
      const outcome = error instanceof ToolFailure ? error.outcome : undefined;
      if (!call.started || outcome === 'blocked' || outcome === 'needs_auth') {
        this.reached--;
      }
      throw error;
    }
  }

  /**
   * Room that the calls of this step that ask have before the others. So at least
   * one of them can wait, and the answer never ends on calls that only failed.
   */
  private keptForAsking(): number {
    const asking = this.calls.filter(
      (c) => c.step === this.step && c.asks && !c.repeated,
    ).length;
    return Math.min(asking, TOOL_CALLS - this.reachedBefore);
  }

  /** Resolves once the answer is stored with `call` as one that may have run. */
  private store(call: Call): Promise<void> {
    const { abort, beforeWrite } = this.opts;
    const turn = this.storing.then(async () => {
      this.assertOpen();
      try {
        await beforeWrite?.(this.snapshot(call));
      } catch (error) {
        abort.abort(STORE_FAILED);
        throw error;
      }
      this.assertOpen();
      // Here, so that the snapshot of the next write already knows.
      call.started = true;
    });
    this.storing = turn.catch(() => undefined);
    return turn;
  }
}
