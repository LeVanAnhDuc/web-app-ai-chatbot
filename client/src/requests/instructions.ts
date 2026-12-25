import { apiFetch } from '@/libs/api';

const PATH = '/settings/instructions';

export const getInstructions = (): Promise<string> =>
  apiFetch<{ instructions: string }>(PATH).then((res) => res.instructions);

/** Resolves with the text as the server stored it. */
export const putInstructions = (instructions: string): Promise<string> =>
  apiFetch<{ instructions: string }>(PATH, {
    method: 'PUT',
    body: JSON.stringify({ instructions }),
  }).then((res) => res.instructions);
