'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FileVersion, FileVersions } from '@ai-chatbot/shared';
import {
  fileContentKey,
  fileTextKey,
  fileVersionsKey,
  storedFilesKey,
} from '@/constants/queryKeys';
import {
  getFileContent,
  getFileText,
  getFileVersions,
  saveFileVersion,
} from '@/requests/attachments';

/** The original of an uploaded file, when it was kept. It never changes. */
export const useFileContent = (id: string) =>
  useQuery({
    queryKey: fileContentKey(id),
    queryFn: () => getFileContent(id),
    staleTime: Infinity,
    retry: 1,
  });

/** What the AI is given of an uploaded file that is no image. */
export const useFileText = (id: string) =>
  useQuery({
    queryKey: fileTextKey(id),
    queryFn: () => getFileText(id),
    staleTime: Infinity,
    retry: 1,
  });

/** The versions of a Word or Excel file. The AI may add one at any time. */
export const useFileVersions = (id: string) =>
  useQuery({
    queryKey: fileVersionsKey(id),
    queryFn: () => getFileVersions(id),
    staleTime: 0,
    retry: 1,
  });

/** Saves a new version of the file `id`, made from the version `baseId`. Throws `ApiError`. */
export function useSaveFileVersion(id: string) {
  const qc = useQueryClient();
  return async (baseId: string, file: Blob): Promise<FileVersion> => {
    const made = await saveFileVersion(baseId, file);
    await qc.cancelQueries({ queryKey: fileVersionsKey(id) });
    qc.setQueryData(fileContentKey(made.id), file);
    qc.setQueryData<FileVersions>(
      fileVersionsKey(id),
      (old) => old && { ...old, items: [...old.items.filter((v) => v.id !== made.id), made] },
    );
    void qc.invalidateQueries({ queryKey: fileVersionsKey(id) });
    void qc.invalidateQueries({ queryKey: storedFilesKey });
    return made;
  };
}
