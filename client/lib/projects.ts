'use client';

import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  LIST_DEFAULT,
  type ProjectDetail,
  type ProjectDocumentInfo,
  type ProjectPage,
} from '@ai-chatbot/shared';
import { ApiError, apiFetch } from './api';
import { isSigningOut } from './conversations';

/** The list. As a prefix it also matches every project below. */
export const projectsKey = ['projects'] as const;
export const projectKey = (id: string) => ['projects', id] as const;

export type ProjectDraft = Pick<ProjectDetail, 'name' | 'description'>;
export type ProjectPatch = Partial<
  Pick<
    ProjectDetail,
    'name' | 'description' | 'instructions' | 'useAccountInstructions' | 'defaultModelId'
  >
>;

export function useProjects() {
  const qc = useQueryClient();
  return useInfiniteQuery({
    queryKey: projectsKey,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(LIST_DEFAULT) });
      if (pageParam) qs.set('cursor', pageParam);
      return apiFetch<ProjectPage>(`/projects?${qs.toString()}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !isSigningOut(qc),
  });
}

/** One project; `null` asks for nothing. */
export function useProject(id: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: projectKey(id ?? ''),
    queryFn: () =>
      apiFetch<{ project: ProjectDetail }>(`/projects/${encodeURIComponent(id ?? '')}`).then(
        (res) => res.project,
      ),
    enabled: id !== null && !isSigningOut(qc),
  });
}

/** Changes on their way to the server, by project. */
const saving = new Map<string, Promise<boolean>>();

/** Resolves once no change of the project is on its way: false when one of them failed. */
export async function projectSettled(id: string): Promise<boolean> {
  let saved = true;
  for (let next = saving.get(id); next; next = saving.get(id)) saved = (await next) && saved;
  return saved;
}

/** Runs one change; `projectSettled` waits for it. */
function track<T>(id: string, change: Promise<T>): Promise<T> {
  const saved = change.then(
    () => true,
    () => false,
  );
  const all: Promise<boolean> = Promise.all([saving.get(id) ?? true, saved]).then((results) => {
    if (saving.get(id) === all) saving.delete(id);
    return results.every(Boolean);
  });
  saving.set(id, all);
  return change;
}

/** Fetches again what the next look needs: the list, and with `id` that project too. */
export function refreshProjects(qc: QueryClient, id?: string): void {
  if (isSigningOut(qc)) return;
  void qc.invalidateQueries({ queryKey: projectsKey, exact: true });
  if (id) void qc.invalidateQueries({ queryKey: projectKey(id) });
}

/** Every change of projects. All throw `ApiError`; the caller shows it. */
export function useProjectActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    /** On top of what is loaded now; a fetch from before the change must not land over it. */
    async function update(id: string, change: (old: ProjectDetail) => ProjectDetail) {
      await qc.cancelQueries({ queryKey: projectKey(id) });
      qc.setQueryData<ProjectDetail>(projectKey(id), (old) => old && change(old));
    }

    return {
      async create(draft: ProjectDraft): Promise<ProjectDetail> {
        const { project } = await apiFetch<{ project: ProjectDetail }>('/projects', {
          method: 'POST',
          body: JSON.stringify(draft),
        });
        qc.setQueryData(projectKey(project.id), project);
        refreshProjects(qc);
        return project;
      },

      async save(id: string, patch: ProjectPatch): Promise<void> {
        const { project } = await track(
          id,
          apiFetch<{ project: ProjectDetail }>(`/projects/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        );
        // Only what this change is about: answers of two changes may arrive in any order.
        const stored = Object.fromEntries(
          Object.keys(patch).map((key) => [key, project[key as keyof ProjectPatch]]),
        ) as ProjectPatch;
        await update(id, (old) => ({ ...old, ...stored }));
        refreshProjects(qc);
      },

      /** Changes only what is shown, before the server has it. */
      show: (id: string, patch: ProjectPatch) => update(id, (old) => ({ ...old, ...patch })),

      /** Deletes the project with its documents and conversations; already gone counts too. */
      async remove(id: string): Promise<void> {
        await ignoreGone(apiFetch(`/projects/${id}`, { method: 'DELETE' }));
        await qc.cancelQueries({ queryKey: projectsKey });
        qc.setQueryData<InfiniteData<ProjectPage>>(
          projectsKey,
          (old) =>
            old && {
              ...old,
              pages: old.pages.map((p) => ({ ...p, items: p.items.filter((x) => x.id !== id) })),
            },
        );
        refreshProjects(qc);
        // The page still shows it while it is being left: only the next visit asks again.
        void qc.invalidateQueries({ queryKey: projectKey(id), refetchType: 'none' });
      },

      async addDocument(id: string, draft: { name: string; content: string }): Promise<void> {
        const { document } = await track(
          id,
          apiFetch<{ document: ProjectDocumentInfo }>(`/projects/${id}/documents`, {
            method: 'POST',
            body: JSON.stringify(draft),
          }),
        );
        await update(id, (old) => withDocuments(old, [...old.documents, document]));
        refreshProjects(qc);
      },

      async removeDocument(id: string, documentId: string): Promise<void> {
        await track(
          id,
          ignoreGone(apiFetch(`/projects/${id}/documents/${documentId}`, { method: 'DELETE' })),
        );
        await update(id, (old) =>
          withDocuments(
            old,
            old.documents.filter((d) => d.id !== documentId),
          ),
        );
        refreshProjects(qc);
      },

      refresh: (id: string) => refreshProjects(qc, id),
    };
  }, [qc]);
}

function withDocuments(project: ProjectDetail, documents: ProjectDocumentInfo[]): ProjectDetail {
  const sum = (list: ProjectDocumentInfo[]) => list.reduce((n, d) => n + d.charCount, 0);
  return {
    ...project,
    documents,
    documentCount: documents.length,
    documentChars: project.documentChars + sum(documents) - sum(project.documents),
  };
}

async function ignoreGone(request: Promise<unknown>): Promise<void> {
  try {
    await request;
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }
}
