import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorBody } from '@ai-chatbot/shared';

const STATE_CHANGING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function hasBody(req: Request): boolean {
  const length = Number(req.headers['content-length'] ?? 0);
  return length > 0 || req.headers['transfer-encoding'] !== undefined;
}

function isJson(contentType: string | undefined): boolean {
  return /^application\/json\s*(;|$)/i.test(contentType ?? '');
}

/** The routes that take a file as their body (ADR-0027, ADR-0033, ADR-0034). */
const UPLOAD_PATH =
  /^\/api\/(?:attachments(?:\/[\w-]+\/versions)?|voice\/transcriptions)$/;

/** Like JSON, a type no HTML form can send: another site needs a CORS preflight for it. */
function isUpload(req: Request): boolean {
  return (
    req.method === 'POST' &&
    UPLOAD_PATH.test(req.path) &&
    req.headers['content-type'] === 'application/octet-stream'
  );
}

/**
 * Login-CSRF defence (runs before any body parser, so it covers every route):
 * 1. a state-changing request whose `Origin` is present and is not exactly the
 *    client origin is refused (403 FORBIDDEN_ORIGIN). No Origin (curl, Next
 *    server-side calls) is allowed;
 * 2. a request body is only accepted as application/json (octet-stream for uploads), so cross-site HTML
 *    forms (urlencoded / text/plain / multipart "simple requests") never parse.
 */
export function requestGuard(clientOrigin: string) {
  const send = (res: Response, status: number, body: ApiErrorBody) => {
    res.status(status).json(body);
  };
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!STATE_CHANGING.has(req.method)) return next();

    const origin = req.headers.origin;
    if (origin !== undefined && origin !== clientOrigin) {
      return send(res, 403, { code: 'FORBIDDEN_ORIGIN' });
    }
    if (
      hasBody(req) &&
      !isJson(req.headers['content-type']) &&
      !isUpload(req)
    ) {
      return send(res, 400, { code: 'VALIDATION_FAILED' });
    }
    next();
  };
}
