import {
  TITLE_EDIT_MAX,
  normalizeTitle,
  titleLength,
} from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';

const NUL = '\u0000';

/** U+0000 stripped (Postgres text cannot hold it), then trimmed and whitespace-collapsed. */
export function cleanTitle(raw: string): string {
  return normalizeTitle(raw.replaceAll(NUL, ''));
}

function titleError(value: unknown): string | null {
  if (typeof value !== 'string') return 'REQUIRED';
  // A lone surrogate is not valid UTF-8; Postgres would refuse it with a 500.
  if (!value.isWellFormed()) return 'REQUIRED';
  const title = cleanTitle(value);
  if (title.length === 0) return 'TITLE_EMPTY';
  // VarChar(100) counts code points, the UI counts graphemes: both must fit.
  const codePoints = Array.from(title).length;
  if (titleLength(title) > TITLE_EDIT_MAX || codePoints > TITLE_EDIT_MAX) {
    return 'TITLE_TOO_LONG';
  }
  return null;
}

/** Body of `PATCH /api/conversations/:id`. */
export class RenameDto {
  @FieldRule((value) => titleError(value))
  title!: string;
}
