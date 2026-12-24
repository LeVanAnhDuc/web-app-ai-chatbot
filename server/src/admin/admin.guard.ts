import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { ApiException } from '../common/api-exception.js';
import { UsersService } from '../users/users.service.js';

/**
 * Runs after AccessGuard. The role is read on every request, never from the
 * token, so taking it away works at once; to anyone else the route does not
 * exist (ADR-0013).
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly users: UsersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { userId } = context.switchToHttp().getRequest<Request>();
    const user = await this.users.findById(userId as string);
    if (user?.role !== 'admin') {
      throw new ApiException(404, { code: 'NOT_FOUND' });
    }
    return true;
  }
}
