import { createContext } from 'react';
import type { Artifact } from './artifacts';

export interface ArtifactCards {
  locate(code: string): { artifact: Artifact; version: number } | null;
  /** The answer it is in is still coming. */
  isWriting(code: string): boolean;
  /** The user changed this version and has not saved it. */
  isUnsaved(key: string, code: string): boolean;
  show(key: string, version: number): void;
  /** Shown to a visitor of a link: what the user changed is not "yours". */
  visitor?: true;
}

/** Null where a page cannot be opened: there its code is shown as any other. */
export const ArtifactCardsContext = createContext<ArtifactCards | null>(null);
