import { jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { SegmentRules } from '../crm/crm.public.js';

export const segments = pgSchema('crm').table('segments', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  name: text('name').notNull(),
  rules: jsonb('rules').$type<SegmentRules>().notNull(),
});

export type RunStats = { targeted?: number; batches?: number; batchesDone?: number };
export const campaigns = pgSchema('crm').table('campaigns', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  name: text('name').notNull(),
  segmentId: uuid('segment_id').notNull(),
  channel: text('channel', { enum: ['push', 'sms'] }).notNull(),
  templateKey: text('template_key').notNull(),
  vars: jsonb('vars').$type<Record<string, string>>().notNull(),
  couponId: uuid('coupon_id'),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  status: text('status', { enum: ['draft', 'scheduled', 'sending', 'sent', 'cancelled'] }).notNull(),
  stats: jsonb('stats').$type<RunStats>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const campaignMessages = pgSchema('crm').table('campaign_messages', {
  campaignId: uuid('campaign_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  brandId: uuid('brand_id').notNull(),
  messageId: text('message_id'),
  status: text('status', { enum: ['sent', 'delivered', 'failed', 'skipped'] }).notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
});
