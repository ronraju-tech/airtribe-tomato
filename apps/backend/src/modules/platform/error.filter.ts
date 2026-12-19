import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { ErrorBody, ErrorCode } from '@airtribe/contracts';
import * as Sentry from '@sentry/node';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { ctx } from './context.js';
import { DomainError, ProviderError } from './errors.js';
import { logger } from './logger.js';

const HTTP_CODES: Record<number, ErrorCode> = { 400: 'VALIDATION_FAILED', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 429: 'RATE_LIMITED' };

/** Maps every error to the one error shape in LLD 4.1. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const traceId = ctx()?.traceId ?? (res.getHeader('x-trace-id') as string | undefined);
    const [status, error] = toError(e);
    if (status >= 500) {
      logger.error({ err: e, traceId }, 'unhandled error');
      Sentry.captureException(e);
    }
    if (error.code === 'RATE_LIMITED' && typeof error.details?.retryAfterS === 'number') res.setHeader('retry-after', String(error.details.retryAfterS));
    res.status(status).json({ error: { ...error, traceId } } satisfies ErrorBody);
  }
}

function toError(e: unknown): [number, Omit<ErrorBody['error'], 'traceId'>] {
  if (e instanceof DomainError) return [e.httpStatus, { code: e.code, message: e.message, details: e.details }];
  if (e instanceof ZodError) return [400, { code: 'VALIDATION_FAILED', message: 'Invalid request', details: { issues: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } }];
  if (e instanceof ProviderError) return [503, { code: 'PROVIDER_UNAVAILABLE', message: `${e.vendor} is unavailable` }];
  if (e instanceof HttpException) {
    const status = e.getStatus();
    return [status, { code: HTTP_CODES[status] ?? (status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED'), message: e.message }];
  }
  return [500, { code: 'INTERNAL', message: 'Internal error' }];
}
