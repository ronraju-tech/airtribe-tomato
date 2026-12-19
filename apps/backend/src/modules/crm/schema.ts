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
