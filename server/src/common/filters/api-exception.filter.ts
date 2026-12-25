import { Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '@ai-chatbot/shared';
import { ApiException } from '../exceptions/api-exception.js';

/**
 * Global filter. The response body is always `{ code, fields?, retryAfterSeconds?, modelIds? }`
 * - never a stack, message or SQL (NFR-SEC-06).
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const { status, body } = this.toResponse(exception, res);

    // A stream already started: the status line is gone, so JSON cannot be
    // written. Log it like a 500 and close the response.
    if (res.headersSent) {
      this.logFailure(http.getRequest<Request>(), status, exception);
      res.end();
      return;
    }

    if (status >= 500) {
      this.logFailure(http.getRequest<Request>(), status, exception);
    }

    res.status(status).json(body);
  }

  /** Log the error only - never the request body (NFR-SEC-02). */
  private logFailure(req: Request, status: number, exception: unknown): void {
    const err = exception instanceof Error ? exception : undefined;
    this.logger.error(
      `${req.method} ${req.path} -> ${status}: ${err?.message ?? 'unknown error'}`,
      err?.stack,
    );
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

    // Nest HttpExceptions and body-parser errors (malformed JSON, 413) both
    // carry a numeric status; anything else is an unexpected failure.
    const status = this.statusOf(exception);
    if (status === 401) {
      return { status: 401, body: { code: 'UNAUTHENTICATED' } };
    }
    if (status === 404) return { status: 404, body: { code: 'NOT_FOUND' } };
    if (status === 429) return { status: 429, body: { code: 'RATE_LIMITED' } };
    if (status !== undefined && status >= 400 && status < 500) {
      return { status: 400, body: { code: 'VALIDATION_FAILED' } };
    }
    return { status: 500, body: { code: 'INTERNAL' } };
  }

  private statusOf(exception: unknown): number | undefined {
    if (exception instanceof HttpException) return exception.getStatus();
    if (typeof exception !== 'object' || exception === null) return undefined;
    const err = exception as {
      status?: unknown;
      statusCode?: unknown;
      type?: unknown;
      expose?: unknown;
    };
    // Only body-parser errors (not HttpExceptions) are trusted by shape; any
    // other object with a `statusCode` (e.g. a provider SDK error) is a 500.
    if (err.type === 'entity.too.large') return 413;
    if (err.type === 'entity.parse.failed') return 400;
    if (typeof err.type === 'string' && err.expose === true) {
      const status = err.status ?? err.statusCode;
      return typeof status === 'number' ? status : undefined;
    }
    return undefined;
  }

  /**
   * ThrottlerGuard sets `Retry-After-<throttler name>` (seconds) on the response
   * before throwing; the unsuffixed name is only used by the `default` throttler.
   */
  private retryAfter(res: Response): { retryAfterSeconds?: number } {
    const header = [
      'Retry-After',
      ...Object.keys(res.getHeaders?.() ?? {}).filter((h) =>
        h.toLowerCase().startsWith('retry-after-'),
      ),
    ]
      .map((name) => res.getHeader(name))
      .find((value) => value !== undefined);
    const seconds = Number(header);
    return Number.isFinite(seconds) && seconds > 0
      ? { retryAfterSeconds: Math.ceil(seconds) }
      : {};
  }
}
