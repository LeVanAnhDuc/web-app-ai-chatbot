'use client';

import { useQueryClient } from '@tanstack/react-query';
import { generateId } from 'ai';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ATTACHMENT_BYTES_MAX,
  ATTACHMENTS_MAX,
  FIELD_ERROR_CODES,
  type AttachmentInfo,
  type FieldErrorCode,
} from '@ai-chatbot/shared';
import { attachmentImageKey } from '@/constants/queryKeys';
import { ApiError } from '@/libs/api';
import { apiErrorKey, errorKey } from '@/libs/errorMessage';
import { removeAttachment, uploadAttachment } from '@/requests/attachments';
import { isPicture, shrinkImage } from '../libs/shrinkImage';

/** A picture larger than this is not even read. */
const PICTURE_BYTES_MAX = 40 * 1024 * 1024;

/** A file of the message being written. */
export interface DraftFile {
  key: string;
  name: string;
  kind: AttachmentInfo['kind'];
  /** The picture, while only this page has it. */
  picture: Blob | null;
  /** Null while it is on its way. */
  info: AttachmentInfo | null;
}

function refusalOf(err: unknown): FieldErrorCode | null {
  const code = err instanceof ApiError ? err.body?.fields?.file : undefined;
  return FIELD_ERROR_CODES.find((known) => known === code) ?? null;
}

/** Files go up as soon as they are picked; a message then only names them. */
export function useDraftFiles() {
  const t = useTranslations('chat.files');
  const tAll = useTranslations();
  const qc = useQueryClient();
  const [files, setFiles] = useState<DraftFile[]>([]);
  const uploads = useRef(new Map<string, AbortController>());
  // What is on its way when the page is left is of no use to anybody.
  useEffect(() => {
    const running = uploads.current;
    return () => running.forEach((upload) => upload.abort());
  }, []);

  function drop(key: string) {
    setFiles((now) => now.filter((file) => file.key !== key));
  }

  async function upload(key: string, file: File) {
    const controller = new AbortController();
    uploads.current.set(key, controller);
    const { signal } = controller;
    const refuse = (reason: string) => {
      drop(key);
      toast.error(t('failed', { name: file.name }), { description: reason });
    };
    try {
      const picture = await isPicture(file);
      if (signal.aborted) return;
      if (file.size > (picture ? PICTURE_BYTES_MAX : ATTACHMENT_BYTES_MAX)) {
        refuse(tAll(errorKey('FILE_TOO_LARGE')));
        return;
      }
      const small = picture ? await shrinkImage(file) : null;
      if (signal.aborted) return;
      if (picture && !small) {
        // Never as it is: a broken image fails every later question, a whole one may say where
        // it was taken.
        refuse(tAll(errorKey('FILE_UNSUPPORTED')));
        return;
      }
      const info = await uploadAttachment(small ?? file, file.name, signal);
      if (signal.aborted) {
        void removeAttachment(info.id).catch(() => undefined);
        return;
      }
      if (small) qc.setQueryData(attachmentImageKey(info.id), small);
      setFiles((now) =>
        now.map((f) => (f.key === key ? { ...f, info, kind: info.kind, picture: small } : f)),
      );
    } catch (err) {
      if (signal.aborted) return;
      const code = refusalOf(err);
      refuse(tAll(code ? errorKey(code) : apiErrorKey(err)));
    } finally {
      uploads.current.delete(key);
    }
  }

  function add(picked: File[]) {
    const room = Math.max(0, ATTACHMENTS_MAX - files.length);
    if (picked.length > room) toast.error(t('tooMany', { max: ATTACHMENTS_MAX }));
    const fresh = picked.slice(0, room).map((file) => ({ key: generateId(), file }));
    setFiles((now) => [
      ...now,
      ...fresh.map(({ key, file }): DraftFile => ({
        key,
        name: file.name,
        // Until it is up; the server has the last word.
        kind: file.type.startsWith('image/') ? 'image' : 'file',
        picture: null,
        info: null,
      })),
    ]);
    for (const { key, file } of fresh) void upload(key, file);
  }

  function remove(key: string) {
    uploads.current.get(key)?.abort();
    const info = files.find((file) => file.key === key)?.info;
    if (info) void removeAttachment(info.id).catch(() => undefined);
    drop(key);
  }

  /** The files for the message that is sent now; the box is empty after it. */
  function take(): AttachmentInfo[] {
    setFiles([]);
    return files.flatMap(({ info }) => info ?? []);
  }

  /** Those of a message that was not sent, in front of what was added meanwhile. */
  function putBack(infos: AttachmentInfo[]) {
    if (infos.length === 0) return;
    setFiles((now) => [
      ...infos
        .filter(({ id }) => !now.some((file) => file.info?.id === id))
        .map((info) => ({ key: info.id, name: info.name, kind: info.kind, picture: null, info })),
      ...now,
    ]);
  }

  return {
    files,
    uploading: files.some((file) => file.info === null),
    /** Only after a message was given back to a box that had files. */
    tooMany: files.length > ATTACHMENTS_MAX,
    hasImage: files.some((file) => file.kind === 'image'),
    add,
    remove,
    take,
    putBack,
  };
}
