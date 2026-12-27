import { Injectable } from '@nestjs/common';

/** A free model that is overloaded or out of requests mostly still is this much later. */
const REMEMBER_MS = 60_000;

/**
 * Which models just failed, for everybody: the keys are shared. In memory only, a hint
 * for the order in which others are tried and never a block.
 */
@Injectable()
export class FailedModels {
  private readonly at = new Map<string, number>();

  note(modelId: string, now = Date.now()): void {
    this.at.set(modelId, now);
  }

  recently(modelId: string, now = Date.now()): boolean {
    const at = this.at.get(modelId);
    return at !== undefined && now - at < REMEMBER_MS;
  }

  /** Test-only. */
  forgetForTests(): void {
    this.at.clear();
  }
}
