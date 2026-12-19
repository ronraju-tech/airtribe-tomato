import { Module } from '@nestjs/common';
import { defineHandler, RETRIES, subscribe, withBrand } from '../platform/platform.public.js';
import { processWebhook } from './capture.js';
import { HooksController } from './hooks.controller.js';
import { ReconciliationController } from './reconcile.controller.js';
import './reconcile.js';
import { requestRefund } from './refunds.js';

defineHandler<{ provider: string; eventId: string }>('payments.webhook', RETRIES.webhooks, (p) => processWebhook(p.provider, p.eventId));

// Full refund when a paid order is rejected or cancelled, or a payment lands on a cancelled order (LLD 5.1, 5.3).
for (const type of ['order.rejected', 'order.cancelled', 'payment.refund_needed']) {
  subscribe<{ reason?: string | null }>(type, `payments.auto-refund:${type}`, (e) =>
    withBrand(e.brandId, () => requestRefund({ orderId: e.aggregateId, reason: e.payload.reason ?? type, actor: { type: 'system' }, idempotencyKey: `${e.aggregateId}:auto` })).then(() => undefined));
}

@Module({ controllers: [HooksController, ReconciliationController] })
export class PaymentsModule {}
