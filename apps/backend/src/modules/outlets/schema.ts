import { getTableColumns, sql } from 'drizzle-orm';
import { bigint, boolean, customType, integer, jsonb, pgSchema, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';

const o = pgSchema('outlets');

/** Write-only geography point; reads go through ST_X / ST_Y (see outletCols). */
const point = customType<{ data: { lat: number; lng: number }; driverData: string }>({
  dataType: () => 'geography(Point, 4326)',
  toDriver: (v) => sql`st_setsrid(st_makepoint(${v.lng}, ${v.lat}), 4326)::geography` as unknown as string,
});

export const outlets = o.table('outlets', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  name: text('name').notNull(),
  address: text('address').notNull(),
  location: point('location').notNull(),
  phone: text('phone'),
  gstin: text('gstin').notNull(),
  fssaiNo: text('fssai_no').notNull(),
  status: text('status', { enum: ['open', 'paused', 'closed'] }).notNull().default('closed'),
  pausedUntil: timestamp('paused_until', { withTimezone: true }),
  prepTimeDefaultMin: integer('prep_time_default_min').notNull().default(20),
  deliveryMode: text('delivery_mode', { enum: ['3pl', 'own'] }).notNull().default('3pl'),
  primaryPartner: text('primary_partner'),
  fallbackPartner: text('fallback_partner'),
  riderAssignTimeoutS: integer('rider_assign_timeout_s').notNull().default(300),
  codEnabled: boolean('cod_enabled').notNull().default(true),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const outletHours = o.table('outlet_hours', {
  outletId: uuid('outlet_id').notNull(),
  brandId: uuid('brand_id').notNull(),
  weekday: smallint('weekday').notNull(),
  opens: time('opens').notNull(),
  closes: time('closes').notNull(),
});

export const deliveryZones = o.table('delivery_zones', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  name: text('name'),
  feeRule: jsonb('fee_rule').$type<{ basePaise: number; perKmPaise: number; includedKm: number; freeAbovePaise: number | null }>().notNull(),
  minOrderPaise: bigint('min_order_paise', { mode: 'number' }).notNull().default(0),
  priority: integer('priority').notNull().default(0),
});

const { location: _l, brandId: _b, archivedAt: _a, updatedAt: _u, ...plain } = getTableColumns(outlets);
/** Select list for an outlet with its location read back as numbers. */
export const outletCols = {
  ...plain,
  lat: sql<number>`st_y(${outlets.location}::geometry)`.as('lat'),
  lng: sql<number>`st_x(${outlets.location}::geometry)`.as('lng'),
};
