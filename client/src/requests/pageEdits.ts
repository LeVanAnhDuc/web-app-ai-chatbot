import type { NewPageEdit, PageEdit } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

const path = (conversationId: string) =>
  `/conversations/${encodeURIComponent(conversationId)}/page-edits`;

/** Versions of pages that the user wrote in a conversation, oldest first. */
export const getPageEdits = async (conversationId: string) =>
  (await apiFetch<{ edits: PageEdit[] }>(path(conversationId))).edits;

export const postPageEdit = async (conversationId: string, edit: NewPageEdit) =>
  (
    await apiFetch<{ edit: PageEdit }>(path(conversationId), {
      method: 'POST',
      body: JSON.stringify(edit),
    })
  ).edit;
