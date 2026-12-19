import { createHash } from 'node:crypto';
import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor, UseInterceptors } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { from, type Observable } from 'rxjs';
import { lastValueFrom } from 'rxjs';
import { ctx } from './context.js';
import { db } from './db.js';
import { DomainError } from './errors.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Idempotency-Key handling (LLD 4.1): the key, a body hash and the response are kept 24 h in the request
 * transaction. A repeat returns the stored response; the same key with another body is 409 IDEMPOTENCY_MISMATCH.
 * A concurrent repeat blocks on the key's row until the first request commits, then reads its response.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    return from(this.handle(req, res, next));
  }

  private async handle(req: Request, res: Response, next: CallHandler) {
    const key = req.header('idempotency-key');
    if (!key || !UUID.test(key)) throw new DomainError('VALIDATION_FAILED', 'Idempotency-Key header (UUID) is required');
    const scope = `${ctx()?.brandId ?? 'platform'}:${req.method} ${req.route?.path ?? req.path}`;
    const hash = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');

    const claimed = await db().execute(sql`
      insert into platform.idempotency_keys (scope, key, request_hash, expires_at)
      values (${scope}, ${key}, ${hash}, now() + interval '24 hours')
      on conflict (scope, key) do update set request_hash = excluded.request_hash, response = null, status_code = null, expires_at = excluded.expires_at
        where platform.idempotency_keys.expires_at < now()
      returning 1`);
    if (claimed.rows.length) {
      const body = await lastValueFrom(next.handle(), { defaultValue: undefined });
      await db().execute(sql`update platform.idempotency_keys set response = ${JSON.stringify(body ?? null)}::jsonb, status_code = ${res.statusCode} where scope = ${scope} and key = ${key}`);
      return body;
    }
    const { rows } = await db().execute<{ request_hash: string; response: unknown; status_code: number }>(sql`
      select request_hash, response, status_code from platform.idempotency_keys where scope = ${scope} and key = ${key}`);
    const row = rows[0]!;
    if (row.request_hash !== hash) throw new DomainError('IDEMPOTENCY_MISMATCH', 'Idempotency-Key was used with a different body');
    res.status(row.status_code);
    res.setHeader('idempotent-replay', 'true');
    return row.response;
  }
}

/** Requires an Idempotency-Key on this route. */
export const Idempotent = () => UseInterceptors(IdempotencyInterceptor);
