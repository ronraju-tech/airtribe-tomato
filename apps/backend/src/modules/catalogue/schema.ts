import { bigint, boolean, integer, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const c = pgSchema('catalogue');

export const categories = c.table('categories', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const items = c.table('items', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  categoryId: uuid('category_id'),
  name: text('name').notNull(),
  description: text('description'),
  basePricePaise: bigint('base_price_paise', { mode: 'number' }).notNull(),
  taxRateBp: integer('tax_rate_bp').notNull().default(500),
  packagingPaise: bigint('packaging_paise', { mode: 'number' }).notNull().default(0),
  vegType: text('veg_type', { enum: ['veg', 'non_veg', 'egg'] }),
  photoKey: text('photo_key'),
  tags: text('tags').array().notNull().default([]),
  sort: integer('sort').notNull().default(0),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const modifierGroups = c.table('modifier_groups', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  name: text('name').notNull(),
  minSelect: integer('min_select').notNull().default(0),
  maxSelect: integer('max_select').notNull().default(1),
});

export const modifiers = c.table('modifiers', {
  id: uuid('id').primaryKey(),
  brandId: uuid('brand_id').notNull(),
  groupId: uuid('group_id').notNull(),
  name: text('name').notNull(),
  pricePaise: bigint('price_paise', { mode: 'number' }).notNull().default(0),
  sort: integer('sort').notNull().default(0),
});

export const itemModifierGroups = c.table('item_modifier_groups', {
  itemId: uuid('item_id').notNull(),
  groupId: uuid('group_id').notNull(),
  brandId: uuid('brand_id').notNull(),
  sort: integer('sort').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.itemId, t.groupId] })]);

export const outletItems = c.table('outlet_items', {
  outletId: uuid('outlet_id').notNull(),
  itemId: uuid('item_id').notNull(),
  brandId: uuid('brand_id').notNull(),
  priceOverridePaise: bigint('price_override_paise', { mode: 'number' }),
  available: boolean('available').notNull().default(true),
  outOfStockUntil: timestamp('out_of_stock_until', { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.outletId, t.itemId] })]);

export const outletModifiers = c.table('outlet_modifiers', {
  outletId: uuid('outlet_id').notNull(),
  modifierId: uuid('modifier_id').notNull(),
  brandId: uuid('brand_id').notNull(),
  outOfStockUntil: timestamp('out_of_stock_until', { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.outletId, t.modifierId] })]);
