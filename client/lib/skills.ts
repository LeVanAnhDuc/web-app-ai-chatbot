'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Skill } from '@ai-chatbot/shared';
import { ApiError, apiFetch } from './api';
import { isSigningOut } from './conversations';

export const skillsKey = ['skills'] as const;

export type SkillDraft = Omit<Skill, 'id'>;

export const skillsQuery = {
  queryKey: skillsKey,
  queryFn: () => apiFetch<{ skills: Skill[] }>('/skills').then((res) => res.skills),
};

/** What the user typed after a leading "/", or null when the text is not a command. */
export function slashQuery(text: string): string | null {
  return /^\/([a-z0-9-]{0,32})$/i.exec(text)?.[1].toLowerCase() ?? null;
}

export function matchSkills(skills: Skill[], query: string): Skill[] {
  return skills.filter((s) => s.name.startsWith(query));
}

/** The account's skills by name. `enabled` lets the composer wait until the menu opens. */
export function useSkills(enabled = true) {
  const qc = useQueryClient();
  return useQuery({
    ...skillsQuery,
    enabled: enabled && !isSigningOut(qc),
  });
}

/** Changes a loaded list. One that was never loaded sees the change in its first fetch. */
async function updateCache(qc: QueryClient, change: (skills: Skill[]) => Skill[]): Promise<void> {
  // A list requested before the change must not land on top of it.
  await qc.cancelQueries({ queryKey: skillsKey });
  qc.setQueryData<Skill[]>(skillsKey, (old) => old && change(old));
}

/** Creates a skill, or changes the one with `id`. Throws `ApiError`; the form shows it. */
export function useSaveSkill(): (draft: SkillDraft, id?: string) => Promise<Skill> {
  const qc = useQueryClient();
  return useCallback(
    async (draft, id) => {
      const { skill } = await apiFetch<{ skill: Skill }>(id ? `/skills/${id}` : '/skills', {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(draft),
      });
      await updateCache(qc, (old) =>
        [...old.filter((s) => s.id !== skill.id), skill].sort((a, b) => (a.name < b.name ? -1 : 1)),
      );
      return skill;
    },
    [qc],
  );
}

/** Deletes a skill. One that is already gone (another tab) counts as deleted. */
export function useDeleteSkill(): (id: string) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (id) => {
      try {
        await apiFetch(`/skills/${id}`, { method: 'DELETE' });
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      await updateCache(qc, (old) => old.filter((s) => s.id !== id));
    },
    [qc],
  );
}
