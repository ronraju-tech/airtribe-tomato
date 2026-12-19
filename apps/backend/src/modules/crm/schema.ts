import { bigint, boolean, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const customers = pgSchema('crm').table('customers', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  phone: text('phone').notNull(),
  name: text('name'),
  email: text('email'),
  marketingConsent: boolean('marketing_consent').notNull().default(false),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  orderCount: integer('order_count').notNull().default(0),
  lastOrderAt: timestamp('last_order_at', { withTimezone: true }),
  lifetimePaise: bigint('lifetime_paise', { mode: 'number' }).notNull().default(0),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const coupons = pgSchema('crm').table('coupons', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  code: text('code').notNull(),
  kind: text('kind', { enum: ['flat', 'percent', 'free_delivery'] }).notNull(),
  value: integer('value').notNull(),
  maxDiscountPaise: bigint('max_discount_paise', { mode: 'number' }),
  minOrderPaise: bigint('min_order_paise', { mode: 'number' }).notNull().default(0),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  totalLimit: integer('total_limit'),
  perCustomerLimit: integer('per_customer_limit').notNull().default(1),
  usedCount: integer('used_count').notNull().default(0),
  firstOrderOnly: boolean('first_order_only').notNull().default(false),
  outletIds: uuid('outlet_ids').array(),
  status: text('status').notNull().default('active'),
});

export const redemptions = pgSchema('crm').table('redemptions', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  couponId: uuid('coupon_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  orderId: uuid('order_id').notNull(),
  discountPaise: bigint('discount_paise', { mode: 'number' }).notNull(),
  status: text('status', { enum: ['held', 'redeemed', 'released'] }).notNull(),
});
