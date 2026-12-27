import type { AttachmentInfo } from './attachments';
import type { PageBlock, PageEdit } from './artifacts';
import type { ProviderId } from './chat';

/** Messages one link holds at most: the newest ones. */
export const SHARE_MESSAGES_MAX = 500;

/** Body of `POST /conversations/:id/shares`: makes the link, or renews what it shows. */
export interface ShareRequest {
  /** Also the pictures and files the user attached. Not for a page. */
  files: boolean;
  /** `ShareInfo.id` of the link to renew: one that was turned off meanwhile stays off. */
  renew?: string;
  /** One version of one page instead of the chat. */
  page?: { key: string; code: string };
}

/** A link of the account that is on. */
export interface ShareInfo {
  id: string;
  /** The secret part of the address, `/s/:token`. */
  token: string;
  conversationId: string;
  /** `PageGroup.key`; null for the chat itself. */
  pageKey: string | null;
  /** `codeMark` of the version it shows; null for a chat. */
  pageMark: string | null;
  title: string;
  files: boolean;
  /** When its content was taken; what came later is not in it. */
  sharedAt: string;
}

/** A message as a stranger sees it. */
export type SharedMessage =
  | {
      id: string;
      role: 'user';
      text: string;
      files: AttachmentInfo[];
      /** Files that were attached and are not shared. */
      hidden: number;
    }
  | {
      id: string;
      role: 'assistant';
      text: string;
      model: string;
      /** Null when the model left the catalogue. */
      provider: ProviderId | null;
      /** It was stopped or failed before its end. */
      unfinished: boolean;
    };

/** What a link shows (`GET /shared/:token`): a copy, taken when it was shared. */
export type SharedContent =
  | {
      kind: 'chat';
      title: string;
      sharedAt: string;
      messages: SharedMessage[];
      edits: PageEdit[];
      /** Older messages were left out. */
      cut: boolean;
    }
  | {
      kind: 'page';
      title: string;
      sharedAt: string;
      page: { kind: PageBlock['kind']; code: string };
    };

/** Tells versions of a page apart without sending their code. Not for security. */
export function codeMark(code: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < code.length; i++) {
    const c = code.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${code.length}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
