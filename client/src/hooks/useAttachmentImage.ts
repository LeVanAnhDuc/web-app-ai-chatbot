'use client';

import { useQuery } from '@tanstack/react-query';
import { attachmentImageKey } from '@/constants/queryKeys';
import { getAttachmentImage } from '@/requests/attachments';

/** The picture of an uploaded image. It never changes. */
export const useAttachmentImage = (id: string) =>
  useQuery({
    queryKey: attachmentImageKey(id),
    queryFn: () => getAttachmentImage(id),
    staleTime: Infinity,
    retry: 1,
  });
