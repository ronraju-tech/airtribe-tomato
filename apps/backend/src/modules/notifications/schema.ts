import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';

export const templates = pgSchema('notifications').table('templates', {
  id: uuid('id').primaryKey(),
  key: text('key').notNull(),
  channel: text('channel').$type<'push' | 'sms' | 'call'>().notNull(),
  brandId: uuid('brand_id'),
  dltTemplateId: text('dlt_template_id'),
  title: text('title'),
  body: text('body').notNull(),
});
