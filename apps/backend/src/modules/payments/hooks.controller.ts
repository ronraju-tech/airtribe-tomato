import { createHash } from 'node:crypto';
import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AccessRule, db, DomainError, enqueue, type PipelineRequest } from '../platform/platform.public.js';
import { paymentProvider } from './payments.js';

/** Gateway webhooks (LLD 4.7): verify, store once in the inbox, answer 200 at once; the worker does the rest. */
@Controller('v1/hooks')
@AccessRule({ brand: 'none', auth: 'none' })
export class HooksController {
  @Post('razorpay')
  @HttpCode(200)
  async razorpay(@Req() req: PipelineRequest & { rawBody?: Buffer }, @Headers('x-razorpay-signature') signature?: string, @Headers('x-razorpay-event-id') eventId?: string) {
    if (!req.rawBody || !signature || !paymentProvider().verifyWebhook(req.rawBody, signature)) throw new DomainError('UNAUTHENTICATED', 'Webhook signature does not match');
    const id = eventId || createHash('sha256').update(req.rawBody).digest('hex');
    const { rows } = await db().execute(sql`
      insert into platform.webhook_inbox (provider, event_id, payload) values ('razorpay', ${id}, ${req.rawBody.toString('utf8')}::jsonb)
      on conflict do nothing returning 1`);
    if (rows.length) await enqueue(`razorpay:${id}`, 'payments.webhook', { provider: 'razorpay', eventId: id });
    return { ok: true };
  }
}
