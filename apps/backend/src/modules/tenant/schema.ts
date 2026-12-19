import { bigint, boolean, jsonb, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const tenant = pgSchema('tenant');

export const brands = tenant.table('brands', {
  id: uuid('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  plan: text('plan', { enum: ['starter', 'growth', 'chain'] }).notNull(),
  status: text('status', { enum: ['onboarding', 'live', 'suspended'] }).notNull().default('onboarding'),
  theme: jsonb('theme').$type<Record<string, unknown>>().notNull().default({}),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
  gatewayAccountId: text('gateway_account_id'),
  orderSeq: bigint('order_seq', { mode: 'number' }).notNull().default(100000),
  orderPrefix: text('order_prefix').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const brandDomains = tenant.table('brand_domains', {
  host: text('host').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
});

export const featureFlags = tenant.table('feature_flags', {
  brandId: uuid('brand_id').notNull(),
  key: text('key').notNull(),
  enabled: boolean('enabled').notNull(),
}, (t) => [primaryKey({ columns: [t.brandId, t.key] })]);
