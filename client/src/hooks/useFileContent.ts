'use client';

import { useQuery } from '@tanstack/react-query';
import { fileContentKey, fileTextKey } from '@/constants/queryKeys';
import { getFileContent, getFileText } from '@/requests/attachments';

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
