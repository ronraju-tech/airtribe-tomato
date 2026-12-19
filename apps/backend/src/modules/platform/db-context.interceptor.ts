import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { withBrand } from './db.js';
import type { PipelineRequest } from './http.js';

/** Runs each handler in one app_user transaction with app.brand_id set to the resolved brand (LLD 7.2). */
@Injectable()
export class DbContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<PipelineRequest>();
    return from(withBrand(req.brandId ?? null, () => lastValueFrom(next.handle(), { defaultValue: undefined }), { traceId: req.traceId, auth: req.auth }));
  }
}
