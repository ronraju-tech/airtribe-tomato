import { getTableColumns, sql } from 'drizzle-orm';
import { bigint, boolean, customType, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Write-only geography point; reads go through ST_X / ST_Y (see addressCols). */
const point = customType<{ data: { lat: number; lng: number }; driverData: string }>({
  dataType: () => 'geography(Point, 4326)',
  toDriver: (v) => sql`st_setsrid(st_makepoint(${v.lng}, ${v.lat}), 4326)::geography` as unknown as string,
});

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
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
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

export const addresses = pgSchema('crm').table('addresses', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  label: text('label'),
  line1: text('line1').notNull(),
  line2: text('line2'),
  landmark: text('landmark'),
  pincode: text('pincode'),
  location: point('location').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

const { id, label, line1, line2, landmark, pincode } = getTableColumns(addresses);
/** Select list for an address as the API returns it. */
export const addressCols = {
  id, label, line1, line2, landmark, pincode,
  lat: sql<number>`st_y(${addresses.location}::geometry)`.as('lat'),
  lng: sql<number>`st_x(${addresses.location}::geometry)`.as('lng'),
};

export const deviceTokens = pgSchema('crm').table('device_tokens', {
  token: text('token').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  customerId: uuid('customer_id'),
  platform: text('platform').$type<'android' | 'ios' | 'web'>(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
});
