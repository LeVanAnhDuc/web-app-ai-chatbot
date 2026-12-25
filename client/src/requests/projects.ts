import {
  LIST_DEFAULT,
  type ProjectDetail,
  type ProjectDocumentInfo,
  type ProjectPage,
} from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export type ProjectDraft = Pick<ProjectDetail, 'name' | 'description'>;
export type ProjectPatch = Partial<
  Pick<
    ProjectDetail,
    'name' | 'description' | 'instructions' | 'useAccountInstructions' | 'defaultModelId'
  >
>;

export function getProjects(cursor: string | null): Promise<ProjectPage> {
  const qs = new URLSearchParams({ limit: String(LIST_DEFAULT) });
  if (cursor) qs.set('cursor', cursor);
  return apiFetch<ProjectPage>(`/projects?${qs.toString()}`);
}

export const getProject = (id: string): Promise<ProjectDetail> =>
  apiFetch<{ project: ProjectDetail }>(`/projects/${encodeURIComponent(id)}`).then(
    (res) => res.project,
  );

export const postProject = (draft: ProjectDraft) =>
  apiFetch<{ project: ProjectDetail }>('/projects', {
    method: 'POST',
    body: JSON.stringify(draft),
  });

export const patchProject = (id: string, patch: ProjectPatch) =>
  apiFetch<{ project: ProjectDetail }>(`/projects/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });

export const deleteProject = (id: string) => apiFetch(`/projects/${id}`, { method: 'DELETE' });

export const postDocument = (id: string, draft: { name: string; content: string }) =>
  apiFetch<{ document: ProjectDocumentInfo }>(`/projects/${id}/documents`, {
    method: 'POST',
    body: JSON.stringify(draft),
  });

export const deleteDocument = (id: string, documentId: string) =>
  apiFetch(`/projects/${id}/documents/${documentId}`, { method: 'DELETE' });
