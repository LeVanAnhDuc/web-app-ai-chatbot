import { describe, it, expect, vi } from 'vitest';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ApiExceptionFilter } from './api-exception.filter.js';

function run(exception: unknown, headers: Record<string, string> = {}) {
  const json = vi.fn();
  const res = {
    getHeader: (name: string) => headers[name],
    getHeaders: () => headers,
    status: vi.fn().mockReturnValue({ json }),
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({ method: 'GET', path: '/x' }),
    }),
  } as unknown as ArgumentsHost;
  new ApiExceptionFilter().catch(exception, host);
  return {
    status: res.status.mock.calls[0]?.[0] as number,
    body: json.mock.calls[0]?.[0] as unknown,
  };
}

describe('ApiExceptionFilter generic mapping', () => {
  it.each([
    [new HttpException('x', 401), 401, 'UNAUTHENTICATED'],
    [new HttpException('x', 404), 404, 'NOT_FOUND'],
    [new HttpException('x', 429), 429, 'RATE_LIMITED'],
    [new ForbiddenException(), 400, 'VALIDATION_FAILED'],
    [new ConflictException(), 400, 'VALIDATION_FAILED'],
    [new PayloadTooLargeException(), 400, 'VALIDATION_FAILED'],
    [new ServiceUnavailableException(), 500, 'INTERNAL'],
    [new InternalServerErrorException(), 500, 'INTERNAL'],
    [new Error('boom'), 500, 'INTERNAL'],
  ])('%s -> %i %s', (exception, status, code) => {
    expect(run(exception)).toEqual({ status, body: { code } });
  });

  it('maps body-parser 413 errors (not HttpExceptions) to 400', () => {
    const byStatus = Object.assign(new Error('too large'), {
      status: 413,
      type: 'request.size.invalid',
      expose: true,
    });
    const byType = Object.assign(new Error('too large'), {
      type: 'entity.too.large',
    });
    expect(run(byStatus)).toEqual({
      status: 400,
      body: { code: 'VALIDATION_FAILED' },
    });
    expect(run(byType)).toEqual({
      status: 400,
      body: { code: 'VALIDATION_FAILED' },
    });
  });

  it('keeps mapping malformed JSON (status 400) to 400', () => {
    const err = Object.assign(new Error('bad json'), {
      statusCode: 400,
      type: 'entity.parse.failed',
      expose: true,
    });
    expect(run(err).status).toBe(400);
  });

  it('does not trust other duck-typed statusCode errors (e.g. SDK errors)', () => {
    expect(run({ statusCode: 401, message: 'bad key' })).toEqual({
      status: 500,
      body: { code: 'INTERNAL' },
    });
    expect(run(Object.assign(new Error('x'), { status: 404 })).status).toBe(
      500,
    );
  });
});

describe('ApiExceptionFilter after headers were sent', () => {
  it('ends the response instead of writing JSON', () => {
    const json = vi.fn();
    const end = vi.fn();
    const res = {
      headersSent: true,
      getHeader: () => undefined,
      getHeaders: () => ({}),
      status: vi.fn().mockReturnValue({ json }),
      end,
    };
    const host = {
      switchToHttp: () => ({
        getResponse: () => res,
        getRequest: () => ({ method: 'POST', path: '/chat' }),
      }),
    } as unknown as ArgumentsHost;
    const filter = new ApiExceptionFilter();
    const logged = vi
      .spyOn(
        (filter as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);

    filter.catch(new HttpException('x', 404), host);

    expect(res.status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledOnce();
    expect(logged).toHaveBeenCalledOnce();
  });
});

describe('ApiExceptionFilter throttling', () => {
  it('reads retryAfterSeconds from the named-throttler header', () => {
    const out = run(new ThrottlerException(), { 'Retry-After-auth': '42' });
    expect(out).toEqual({
      status: 429,
      body: { code: 'RATE_LIMITED', retryAfterSeconds: 42 },
    });
  });

  it('also reads the unsuffixed Retry-After header', () => {
    const out = run(new ThrottlerException(), { 'Retry-After': '7' });
    expect(out.body).toEqual({ code: 'RATE_LIMITED', retryAfterSeconds: 7 });
  });
});
