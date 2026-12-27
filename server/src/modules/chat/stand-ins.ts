import { FALLBACK_ORDER } from '../ai/models.config.js';
import type { ModelConfig } from '../ai/models.config.js';

/** How many other models are tried after the one the user chose. */
const STAND_INS_MAX = 2;

/**
 * Who may answer when `chosen` fails, in the order to try. `usable` are the models with a
 * key that the user has not used up and that can do what this turn needs. Those that did
 * not just fail go first, then those of a provider that is not in the row yet: a provider
 * mostly fails for all of its models.
 */
export function pickStandIns(
  chosen: ModelConfig,
  usable: ModelConfig[],
  failedRecently: (modelId: string) => boolean,
): ModelConfig[] {
  const left = FALLBACK_ORDER.flatMap(
    (id) => usable.find((m) => m.id === id && id !== chosen.id) ?? [],
  );
  const picked: ModelConfig[] = [];
  while (picked.length < STAND_INS_MAX && left.length > 0) {
    const providers = new Set([chosen, ...picked].map((m) => m.provider));
    const penalty = (m: ModelConfig) =>
      (failedRecently(m.id) ? 2 : 0) + (providers.has(m.provider) ? 1 : 0);
    // The first of the best: `left` is in the order of preference.
    const best = Math.min(...left.map(penalty));
    const at = left.findIndex((m) => penalty(m) === best);
    picked.push(...left.splice(at, 1));
  }
  return picked;
}
