import { PAGE_CODE_MAX } from '@ai-chatbot/shared';
import type { ShareRequest } from '@ai-chatbot/shared';
import { isUuid } from '../../common/validation/uuid.js';
import { FieldRule } from '../../common/validation/field-rule.js';

const KEY_MAX = 1_000;

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= max &&
  value.isWellFormed() &&
  !value.includes('\0');

/** Body of `POST /api/conversations/:id/shares`. */
export class ShareDto implements ShareRequest {
  @FieldRule((value) => (typeof value === 'boolean' ? null : 'REQUIRED'))
  files!: boolean;

  @FieldRule((value) =>
    value === undefined || (typeof value === 'string' && isUuid(value))
      ? null
      : 'REQUIRED',
  )
  renew?: string;

  @FieldRule((value) => {
    if (value === undefined) return null;
    const page = value as { key?: unknown; code?: unknown } | null;
    return isText(page?.key, KEY_MAX) && isText(page?.code, PAGE_CODE_MAX)
      ? null
      : 'REQUIRED';
  })
  page?: { key: string; code: string };
}
