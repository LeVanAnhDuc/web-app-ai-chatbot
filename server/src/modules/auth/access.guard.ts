import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { ACCESS_COOKIE } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { TokenService } from './token.service.js';

declare module 'express' {
  interface Request {
    /** Set by AccessGuard on authenticated routes. */
    userId?: string;
  }
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const cookie: unknown = req.cookies?.[ACCESS_COOKIE];
    const result =
      typeof cookie === 'string' && cookie
        ? await this.tokens.verifyAccess(cookie)
        : null;
    if (!result) throw new ApiException(401, { code: 'UNAUTHENTICATED' });
    req.userId = result.userId;
    return true;
  }
}
