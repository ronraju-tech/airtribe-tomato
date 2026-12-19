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
