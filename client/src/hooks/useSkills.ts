'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { InstalledPlugin, Skill } from '@ai-chatbot/shared';
import { installedKey, skillsKey } from '@/constants/queryKeys';
import { deleteSkill, getSkills, saveSkill, type SkillDraft } from '@/requests/skills';
import { ApiError } from '@/libs/api';
import { isSigningOut } from '@/libs/signingOut';
import { installedQuery, useInstalledPlugins } from './usePlugins';

const skillsQuery = {
  queryKey: skillsKey,
  queryFn: getSkills,
};

/** The skill called for one message. One of an app has its id, `notion:tom-tat`, as its name. */
export type SkillRef = Pick<Skill, 'id' | 'name'>;
export type CallableSkill = SkillRef & Pick<Skill, 'description'>;

/** Whether a skill comes with an app: an own one has no colon in its id. */
export const isAppSkill = ({ id }: Pick<Skill, 'id'>) => id.includes(':');

/** What the user typed after a leading "/", or null when the text is not a command. */
export function slashQuery(text: string): string | null {
  return /^\/([a-z0-9-]{0,32}(?::[a-z0-9-]{0,32})?)$/i.exec(text)?.[1].toLowerCase() ?? null;
}

/** By the start of the name; for a skill of an app also of the part after the colon. */
export function matchSkills<T extends Pick<Skill, 'name'>>(skills: T[], query: string): T[] {
  return skills.filter(
    ({ name }) => name.startsWith(query) || name.split(':')[1]?.startsWith(query),
  );
}

/** Those of the apps that are switched on. */
const appSkills = (plugins: InstalledPlugin[]): CallableSkill[] =>
  plugins
    .filter((p) => p.enabled)
    .flatMap((p) => p.skills.map(({ id, description }) => ({ id, name: id, description })));

/** The skill that has this name now; null when there is none, or that cannot be found out. */
export async function findSkill(qc: QueryClient, name: string): Promise<SkillRef | null> {
  try {
    const skills: SkillRef[] = name.includes(':')
      ? appSkills(await qc.fetchQuery(installedQuery))
      : await qc.fetchQuery(skillsQuery);
    const skill = skills.find((s) => s.name === name);
    return skill ? { id: skill.id, name: skill.name } : null;
  } catch {
    return null;
  }
}

/** A skill turned out to be gone: the lists are read again when they are next looked at. */
export function forgetSkills(qc: QueryClient): void {
  for (const queryKey of [skillsKey, installedKey]) void qc.invalidateQueries({ queryKey });
}

/** The account's skills by name. `enabled` lets the composer wait until the menu opens. */
export function useSkills(enabled = true) {
  const qc = useQueryClient();
  return useQuery({
    ...skillsQuery,
    enabled: enabled && !isSigningOut(qc),
  });
}

/** What "/" can call: the account's skills, then `withApps` those of its apps. */
export function useCallableSkills({ enabled, withApps }: { enabled: boolean; withApps: boolean }) {
  const own = useSkills(enabled);
  const apps = useInstalledPlugins(enabled && withApps);
  const isLoading = (q: typeof own | typeof apps) => q.data === undefined && q.isFetching;
  const isFailed = (q: typeof own | typeof apps) =>
    q.data === undefined && q.isError && !q.isFetching;
  // The own ones come first, so nothing is listed that they would push down.
  const ownLoading = isLoading(own);
  const failed: 'own' | 'apps' | null = isFailed(own)
    ? 'own'
    : withApps && isFailed(apps)
      ? 'apps'
      : null;
  const skills: CallableSkill[] = ownLoading
    ? []
    : [...(own.data ?? []), ...(withApps ? appSkills(apps.data ?? []) : [])];
  return {
    skills,
    /** Some are still on their way. */
    loading: ownLoading || (withApps && isLoading(apps)),
    /** Which list could not be loaded; the own one when neither could. */
    failed,
    retry() {
      if (isFailed(own)) void own.refetch();
      if (withApps && isFailed(apps)) void apps.refetch();
    },
  };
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
      const { skill } = await saveSkill(draft, id);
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
        await deleteSkill(id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      await updateCache(qc, (old) => old.filter((s) => s.id !== id));
    },
    [qc],
  );
}
