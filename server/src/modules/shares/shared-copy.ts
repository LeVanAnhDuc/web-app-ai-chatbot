import { groupPages, pageTitle, partsText } from '@ai-chatbot/shared';
import type {
  AttachmentInfo,
  ModelInfo,
  PageEdit,
  SharedContent,
  SharedMessage,
} from '@ai-chatbot/shared';

type Chat = Extract<SharedContent, { kind: 'chat' }>;
type Page = Extract<SharedContent, { kind: 'page' }>;
/** `Share.content`; its title and time are columns. */
export type StoredShare =
  Omit<Chat, 'title' | 'sharedAt'> | Omit<Page, 'title' | 'sharedAt'>;

export interface SourceMessage {
  id: string;
  role: 'user' | 'assistant';
  parts: { type: string; text?: string }[];
  modelId: string | null;
  status: string;
  files: AttachmentInfo[];
}

/**
 * The copy a stranger gets. It names every field it takes: what the AI read from files and
 * apps, instructions, skills and errors must not get out because a column was added
 * (invariant 41).
 */
export function chatCopy(
  source: SourceMessage[],
  edits: PageEdit[],
  models: ModelInfo[],
  opts: { files: boolean; cut: boolean },
): Omit<Chat, 'title' | 'sharedAt'> {
  const messages: SharedMessage[] = [];
  for (const { id, role, parts, modelId, status, files } of source) {
    const text = partsText(parts);
    if (role === 'user') {
      messages.push({
        id,
        role,
        text,
        files: opts.files ? files : [],
        hidden: opts.files ? 0 : files.length,
      });
    } else if (text.trim() !== '') {
      const model = models.find((m) => m.id === modelId);
      messages.push({
        id,
        role,
        text,
        model: model?.label ?? modelId ?? '',
        provider: model?.provider ?? null,
        unfinished: status !== 'complete',
      });
    }
  }
  const ids = new Set(messages.map((m) => m.id));
  return {
    kind: 'chat',
    messages,
    edits: edits
      .filter((e) => ids.has(e.messageId))
      .map(({ id, messageId, after, key, code }) => ({
        id,
        messageId,
        after,
        key,
        code,
      })),
    cut: opts.cut,
  };
}

/** The version of a page the user looks at; null when the conversation has no such one. */
export function pageCopy(
  source: SourceMessage[],
  edits: PageEdit[],
  { key, code }: { key: string; code: string },
): { title: string; content: Omit<Page, 'title' | 'sharedAt'> } | null {
  // By its code: the key depends on how much of a long chat the browser has loaded.
  const groups = groupPages(
    source.map(({ id, role, parts }) => ({
      id,
      texts: role === 'assistant' ? textRuns(parts) : [],
    })),
    edits,
  ).filter((g) => g.versions.some((v) => v.code === code));
  const group = groups.find((g) => g.key === key) ?? groups[0];
  if (!group) return null;
  return {
    // Of this version: a later one may be called something else.
    title: pageTitle(code),
    content: { kind: 'page', page: { kind: group.kind, code } },
  };
}

/** The text between the uses of tools, as the client puts it together. */
function textRuns(parts: SourceMessage['parts']): string[] {
  const runs: string[] = [];
  let open = false;
  for (const part of parts) {
    if (part.type !== 'text') open = false;
    else if (open) runs[runs.length - 1] += part.text ?? '';
    else {
      runs.push(part.text ?? '');
      open = true;
    }
  }
  return runs;
}
