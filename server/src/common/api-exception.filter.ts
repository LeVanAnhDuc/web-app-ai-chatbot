import { Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '@ai-chatbot/shared';
import { ApiException } from './api-exception.js';

/**
 * Global filter. The response body is always `{ code, fields?, retryAfterSeconds? }`
 * - never a stack, message or SQL (NFR-SEC-04).
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const { status, body } = this.toResponse(exception, res);

    if (status >= 500) {
      // Log the error only - never the request body (NFR-SEC-02).
      const req = http.getRequest<Request>();
      const err = exception instanceof Error ? exception : undefined;
      this.logger.error(
        `${req.method} ${req.path} -> ${status}: ${err?.message ?? 'unknown error'}`,
        err?.stack,
      );
    }

    res.status(status).json(body);
  }

  private toResponse(
    exception: unknown,
    res: Response,
  ): {
    status: number;
    body: ApiErrorBody;
  } {
    if (exception instanceof ApiException) {
      return {
        status: exception.getStatus(),
        body: exception.getResponse() as ApiErrorBody,
      };
    }

    if (exception instanceof ThrottlerException) {
      return {
        status: HttpStatus.TOO_MANY_REQUESTS,
        body: { code: 'RATE_LIMITED', ...this.retryAfter(res) },
      };
    }

    if (exception instanceof HttpException) {
      switch (exception.getStatus()) {
        case HttpStatus.BAD_REQUEST:
          return {
            status: 400,
            body: { code: 'VALIDATION_FAILED' },
          };
        case HttpStatus.UNAUTHORIZED:
          return { status: 401, body: { code: 'UNAUTHENTICATED' } };
        case HttpStatus.NOT_FOUND:
          return { status: 404, body: { code: 'NOT_FOUND' } };
        case HttpStatus.TOO_MANY_REQUESTS:
          return { status: 429, body: { code: 'RATE_LIMITED' } };
      }
    } else if (this.isBodyParserError(exception)) {
      return { status: 400, body: { code: 'VALIDATION_FAILED' } };
    }

    return { status: 500, body: { code: 'INTERNAL' } };
  }

  /** Malformed JSON etc. - raised by express body-parser, not an HttpException. */
  private isBodyParserError(exception: unknown): boolean {
    const status = (exception as { status?: unknown } | null)?.status;
    return status === 400;
  }

  /**
   * ThrottlerGuard sets `Retry-After` (seconds) on the response before throwing.
   */
  private retryAfter(res: Response): { retryAfterSeconds?: number } {
    const seconds = Number(res.getHeader('Retry-After'));
    return Number.isFinite(seconds) && seconds > 0
      ? { retryAfterSeconds: Math.ceil(seconds) }
      : {};
  }
}
