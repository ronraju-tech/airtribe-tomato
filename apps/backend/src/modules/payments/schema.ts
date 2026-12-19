import { bigint, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const payments = pgSchema('payments').table('payments', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  orderId: uuid('order_id').notNull(),
  provider: text('provider').notNull().default('razorpay'),
  providerOrderId: text('provider_order_id'),
  providerPaymentId: text('provider_payment_id'),
  method: text('method'),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  status: text('status', { enum: ['created', 'authorized', 'captured', 'failed'] }).notNull(),
  failureCode: text('failure_code'),
  capturedAt: timestamp('captured_at', { withTimezone: true }),
});

export const refunds = pgSchema('payments').table('refunds', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  paymentId: uuid('payment_id').notNull(),
  orderId: uuid('order_id').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  reason: text('reason').notNull(),
  actorType: text('actor_type').notNull(),
  actorId: text('actor_id'),
  providerRefundId: text('provider_refund_id'),
  status: text('status', { enum: ['requested', 'processed', 'failed'] }).notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
});
