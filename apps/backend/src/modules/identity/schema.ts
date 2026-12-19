import { pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const identity = pgSchema('identity');

export const staffUsers = identity.table('staff_users', {
  id: uuid('id').primaryKey(),
  email: text('email').unique(),
  phone: text('phone').unique(),
  passwordHash: text('password_hash'),
  name: text('name').notNull(),
  status: text('status', { enum: ['active', 'disabled'] }).notNull().default('active'),
});

export const staffRoles = identity.table('staff_roles', {
  id: uuid('id').primaryKey(),
  staffId: uuid('staff_id').notNull(),
  brandId: uuid('brand_id'),
  outletId: uuid('outlet_id'),
  role: text('role', { enum: ['platform_admin', 'platform_support', 'brand_owner', 'brand_manager', 'outlet_manager', 'outlet_staff'] }).notNull(),
});

export const refreshTokens = identity.table('refresh_tokens', {
  id: uuid('id').primaryKey(),
  familyId: uuid('family_id').notNull(),
  subjectType: text('subject_type', { enum: ['customer', 'staff'] }).notNull(),
  subjectId: uuid('subject_id').notNull(),
  brandId: uuid('brand_id'),
  tokenHash: text('token_hash').notNull().unique(),
  deviceId: text('device_id'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});
