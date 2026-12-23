/** Limits of projects (FR-18) and their documents (FR-19); lengths in code points after `cleanText`. */
export const PROJECT_NAME_MAX = 100;
export const PROJECT_DESCRIPTION_MAX = 200;
export const PROJECTS_MAX = 50;
export const DOCUMENT_NAME_MAX = 120;
/** Per project. */
export const DOCUMENTS_MAX = 20;
/** All documents of one project together: they are sent whole with every turn. */
export const DOCUMENTS_CHARS_MAX = 20_000;

/** A project in the list; dates are ISO 8601 strings. */
export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  conversationCount: number;
  documentCount: number;
}

export interface ProjectPage {
  items: ProjectSummary[];
  nextCursor: string | null;
}

/** A document without its text, which never leaves the server again once stored. */
export interface ProjectDocumentInfo {
  id: string;
  name: string;
  charCount: number;
  createdAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  instructions: string;
  /** False: answers in this project ignore the account instructions. */
  useAccountInstructions: boolean;
  /** May name a model that is no longer offered. */
  defaultModelId: string | null;
  /** Oldest first. */
  documents: ProjectDocumentInfo[];
  /** Characters of all documents together, out of DOCUMENTS_CHARS_MAX. */
  documentChars: number;
}

/** The project a conversation belongs to, as shown beside it. */
export interface ProjectRef {
  id: string;
  name: string;
}
