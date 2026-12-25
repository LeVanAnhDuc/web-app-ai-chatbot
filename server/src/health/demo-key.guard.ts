import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ApiException } from '../common/exceptions/api-exception.js';
import { Request } from 'express';

@Injectable()
export class DemoKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const demoKey: unknown = req.headers?.['x-demo-key'] ?? null;

    if (demoKey !== '123') {
      throw new ApiException(401, { code: 'UNAUTHENTICATED' });
    }

    return true;
  }
}
