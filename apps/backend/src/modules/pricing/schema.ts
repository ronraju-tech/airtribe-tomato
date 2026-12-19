import type { Address, QuoteRequest, z } from '@airtribe/contracts';
import { bigint, jsonb, pgSchema, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Priced } from './domain/price.js';

export const quotes = pgSchema('orders').table('quotes', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  customerId: uuid('customer_id'),
  payload: jsonb('payload').$type<{ request: z.infer<typeof QuoteRequest>; address: Address | null; priced: Priced; etaMin: number | null }>().notNull(),
  totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});
