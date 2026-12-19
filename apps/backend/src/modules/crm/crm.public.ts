import type { Address, Customer } from '@airtribe/contracts';
import { and, count, eq, inArray, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { ctx, db, DomainError, emit } from '../platform/platform.public.js';
import { addressCols, addresses, coupons, customers, deviceTokens, redemptions } from './schema.js';

const toCustomer = (c: typeof customers.$inferSelect): Customer => ({ id: c.id, phone: c.phone, name: c.name, email: c.email, marketingConsent: c.marketingConsent });

/** Finds the customer for this phone in the current brand, creating it on first login. */
export async function findOrCreateCustomer(phone: string): Promise<Customer> {
  const brandId = ctx()?.brandId;
  if (!brandId) throw new Error('findOrCreateCustomer needs a brand transaction');
  const [created] = await db().insert(customers).values({ id: uuidv7(), brandId, phone }).onConflictDoNothing().returning();
  if (created) {
    await emit('customer.registered', created.id, { customerId: created.id });
    return toCustomer(created);
  }
  const [c] = await db().select().from(customers).where(and(eq(customers.brandId, brandId), eq(customers.phone, phone)));
  if (!c || c.deletedAt) throw new DomainError('FORBIDDEN', 'Account was deleted');
  return toCustomer(c);
}

export async function getCustomer(id: string): Promise<Customer | null> {
  const [c] = await db().select().from(customers).where(eq(customers.id, id));
  return c && !c.deletedAt ? toCustomer(c) : null;
}

/** A coupon of this brand by code (case-insensitive), or null. */
export async function findCoupon(code: string) {
  const [c] = await db().select().from(coupons).where(sql`upper(${coupons.code}) = upper(${code})`);
  return c ?? null;
}

/** What coupon rules need about a customer: past orders and this coupon's held or redeemed uses. */
export async function customerCouponStats(customerId: string, couponId: string) {
  const [c] = await db().select({ orderCount: customers.orderCount }).from(customers).where(eq(customers.id, customerId));
  const [u] = await db().select({ n: count() }).from(redemptions)
    .where(and(eq(redemptions.customerId, customerId), eq(redemptions.couponId, couponId), inArray(redemptions.status, ['held', 'redeemed'])));
  return { orderCount: c?.orderCount ?? 0, couponUses: Number(u?.n ?? 0) };
}

export const toAddress = ({ lat, lng, ...a }: { lat: number; lng: number } & Omit<Address, 'location'>): Address => ({ ...a, location: { lat, lng } });

/** The customer's own address, or NOT_FOUND. RLS scopes the brand; the customer filter scopes the person. */
export async function getAddress(customerId: string, addressId: string): Promise<Address> {
  const [a] = await db().select(addressCols).from(addresses).where(and(eq(addresses.id, addressId), eq(addresses.customerId, customerId)));
  if (!a) throw new DomainError('NOT_FOUND', 'Address not found');
  return toAddress(a);
}

/** Holds a coupon use for an order until it is redeemed on delivery or released on cancel (LLD 5.1). */
export async function holdCoupon(i: { couponId: string; customerId: string; orderId: string; discountPaise: number }) {
  await db().insert(redemptions).values({ id: uuidv7(), brandId: ctx()!.brandId!, ...i, status: 'held' });
}

/** Gives a held coupon use back when its order is cancelled or rejected. */
export async function releaseCoupon(orderId: string) {
  await db().update(redemptions).set({ status: 'released' }).where(and(eq(redemptions.orderId, orderId), eq(redemptions.status, 'held')));
}

/** The customer's push tokens. */
export const customerTokens = async (customerId: string) =>
  (await db().select({ token: deviceTokens.token }).from(deviceTokens).where(eq(deviceTokens.customerId, customerId))).map((t) => t.token);

/** Drops tokens the push provider reported as invalid. */
export async function dropTokens(tokens: string[]) {
  if (tokens.length) await db().delete(deviceTokens).where(inArray(deviceTokens.token, tokens));
}
