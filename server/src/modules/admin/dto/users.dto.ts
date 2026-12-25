import { IsOptional } from 'class-validator';
import { USER_PAGE_SIZES } from '@ai-chatbot/shared';
import type { UserRole } from '@ai-chatbot/shared';
import { FieldRule } from '../../../common/validation/field-rule.js';

const SIZES: readonly string[] = USER_PAGE_SIZES.map(String);

/** Query of `GET /api/admin/users`; every value arrives as a string. */
export class UsersQueryDto {
  @IsOptional()
  @FieldRule((value) =>
    typeof value === 'string' && value.isWellFormed() ? null : 'REQUIRED',
  )
  q?: string;

  /** From 1. Seven digits keep the offset within what Postgres takes. */
  @IsOptional()
  @FieldRule((value) =>
    typeof value === 'string' && /^[1-9]\d{0,6}$/.test(value)
      ? null
      : 'REQUIRED',
  )
  page?: string;

  @IsOptional()
  @FieldRule((value) =>
    typeof value === 'string' && SIZES.includes(value) ? null : 'REQUIRED',
  )
  size?: string;
}

/** Body of `PUT /api/admin/users/:id/role`. */
export class RoleDto {
  @FieldRule((value) =>
    value === 'user' || value === 'admin' ? null : 'REQUIRED',
  )
  role!: UserRole;
}
