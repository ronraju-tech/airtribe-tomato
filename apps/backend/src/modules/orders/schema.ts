import { bigint, bigserial, integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { ActorType, OrderStatus, OrderType } from './domain/machine.js';

const o = pgSchema('orders');

export const orders = o.table('orders', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  number: text('number').notNull(),
  type: text('type').$type<OrderType>().notNull(),
  status: text('status').$type<OrderStatus>().notNull(),
  scheduledFor: timestamp('scheduled_for', { withTimezone: true }),
  paymentMethod: text('payment_method', { enum: ['online', 'cod'] }).notNull(),
  addressSnapshot: jsonb('address_snapshot'),
  subtotalPaise: bigint('subtotal_paise', { mode: 'number' }).notNull(),
  discountPaise: bigint('discount_paise', { mode: 'number' }).notNull().default(0),
  packagingPaise: bigint('packaging_paise', { mode: 'number' }).notNull().default(0),
  deliveryFeePaise: bigint('delivery_fee_paise', { mode: 'number' }).notNull().default(0),
  taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
  totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
  quoteId: uuid('quote_id').notNull(),
  couponId: uuid('coupon_id'),
  prepTimeMin: integer('prep_time_min'),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  readyAt: timestamp('ready_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  cancelReason: text('cancel_reason'),
  cancelledBy: text('cancelled_by'),
  customerNote: text('customer_note'),
  idempotencyKey: text('idempotency_key').notNull(),
  version: integer('version').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export type OrderRow = typeof orders.$inferSelect;

export const orderItems = o.table('order_items', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  orderId: uuid('order_id').notNull(),
  itemId: uuid('item_id').notNull(),
  name: text('name').notNull(),
  unitPricePaise: bigint('unit_price_paise', { mode: 'number' }).notNull(),
  modifiers: jsonb('modifiers').$type<{ id: string; name: string; pricePaise: number }[]>().notNull().default([]),
  qty: integer('qty').notNull(),
  taxRateBp: integer('tax_rate_bp').notNull(),
  lineTotalPaise: bigint('line_total_paise', { mode: 'number' }).notNull(),
});

export const orderEvents = o.table('order_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  brandId: uuid('brand_id').notNull(),
  orderId: uuid('order_id').notNull(),
  fromStatus: text('from_status').$type<OrderStatus>(),
  toStatus: text('to_status').$type<OrderStatus>().notNull(),
  actorType: text('actor_type').$type<ActorType>().notNull(),
  actorId: text('actor_id'),
  reason: text('reason'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
});

export const ratings = o.table('ratings', {
  orderId: uuid('order_id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  stars: integer('stars').notNull(),
  comment: text('comment'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type InvoiceSnapshot = {
  outlet: { name: string; address: string; gstin: string; fssaiNo: string };
  orderNumber: string; type: 'delivery' | 'takeaway'; paymentMethod: 'online' | 'cod'; deliverTo: string | null;
  lines: Array<{ name: string; qty: number; unitPricePaise: number; lineTotalPaise: number; discountPaise: number; taxRateBp: number; taxPaise: number }>;
  subtotalPaise: number; discountPaise: number; packagingPaise: number; packagingTaxPaise: number;
  deliveryFeePaise: number; deliveryTaxPaise: number; taxPaise: number; totalPaise: number;
};
export const invoices = pgSchema('orders').table('invoices', {
  orderId: uuid('order_id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  number: text('number').notNull(),
  fy: text('fy').notNull(),
  seq: integer('seq').notNull(),
  snapshot: jsonb('snapshot').$type<InvoiceSnapshot>().notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
});
