import type { Skill } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export type SkillDraft = Omit<Skill, 'id'>;

export const getSkills = (): Promise<Skill[]> =>
  apiFetch<{ skills: Skill[] }>('/skills').then((res) => res.skills);

/** Creates a skill, or changes the one with `id`. */
export const saveSkill = (draft: SkillDraft, id?: string) =>
  apiFetch<{ skill: Skill }>(id ? `/skills/${id}` : '/skills', {
    method: id ? 'PATCH' : 'POST',
    body: JSON.stringify(draft),
  });

export const deleteSkill = (id: string) => apiFetch(`/skills/${id}`, { method: 'DELETE' });
