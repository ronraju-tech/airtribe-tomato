import { bigint, doublePrecision, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { DeliveryStatus } from './ports.js';

const d = pgSchema('delivery');

export type JobStatus = 'requested' | DeliveryStatus;
export const ACTIVE: JobStatus[] = ['requested', 'assigned', 'arrived_pickup', 'picked_up'];

export const jobs = d.table('jobs', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  orderId: uuid('order_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  partner: text('partner').notNull(),
  partnerJobId: text('partner_job_id'),
  attempt: integer('attempt').notNull(),
  status: text('status').$type<JobStatus>().notNull(),
  quotedFeePaise: bigint('quoted_fee_paise', { mode: 'number' }),
  finalFeePaise: bigint('final_fee_paise', { mode: 'number' }),
  riderName: text('rider_name'),
  riderPhoneMasked: text('rider_phone_masked'),
  trackingUrl: text('tracking_url'),
  etaPickupAt: timestamp('eta_pickup_at', { withTimezone: true }),
  etaDropAt: timestamp('eta_drop_at', { withTimezone: true }),
  failureReason: text('failure_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export type JobRow = typeof jobs.$inferSelect;

export const riderLocations = d.table('rider_locations', {
  jobId: uuid('job_id').notNull(),
  brandId: uuid('brand_id').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull(),
});
