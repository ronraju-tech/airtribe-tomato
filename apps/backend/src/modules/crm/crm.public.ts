import type { Address, Customer } from '@airtribe/contracts';
import { and, count, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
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
  // used_count counts held and redeemed uses, so concurrent orders can't pass total_limit.
  const [c] = await db().update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` })
    .where(and(eq(coupons.id, i.couponId), sql`(${coupons.totalLimit} is null or ${coupons.usedCount} < ${coupons.totalLimit})`)).returning({ id: coupons.id });
  if (!c) throw new DomainError('COUPON_INVALID', 'This coupon has been used up');
  await db().insert(redemptions).values({ id: uuidv7(), brandId: ctx()!.brandId!, ...i, status: 'held' });
}

/** Gives a held coupon use back when its order is cancelled or rejected. */
export async function releaseCoupon(orderId: string) {
  const [r] = await db().update(redemptions).set({ status: 'released' }).where(and(eq(redemptions.orderId, orderId), eq(redemptions.status, 'held'))).returning();
  if (r) await db().update(coupons).set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)` }).where(eq(coupons.id, r.couponId));
}

/** The order was delivered or collected: the coupon use is final, and the customer's stats move (LLD 5.1). */
export async function completeOrder(orderId: string, customerId: string, totalPaise: number) {
  await db().update(redemptions).set({ status: 'redeemed' }).where(and(eq(redemptions.orderId, orderId), eq(redemptions.status, 'held')));
  await db().update(customers).set({
    orderCount: sql`${customers.orderCount} + 1`, lifetimePaise: sql`${customers.lifetimePaise} + ${totalPaise}`, lastOrderAt: new Date(),
  }).where(eq(customers.id, customerId));
}

/** The customer's push tokens. */
export const customerTokens = async (customerId: string) =>
  (await db().select({ token: deviceTokens.token }).from(deviceTokens).where(eq(deviceTokens.customerId, customerId))).map((t) => t.token);

/** Drops tokens the push provider reported as invalid. */
export async function dropTokens(tokens: string[]) {
  if (tokens.length) await db().delete(deviceTokens).where(inArray(deviceTokens.token, tokens));
}

/** Segment rules (LLD 6.3): customers who opted in to marketing, with at least minOrders orders and none in the last inactiveDays. */
export type SegmentRules = { minOrders?: number; inactiveDays?: number };
const inSegment = (r: SegmentRules) => and(
  eq(customers.marketingConsent, true), isNull(customers.deletedAt),
  r.minOrders ? gte(customers.orderCount, r.minOrders) : undefined,
  r.inactiveDays ? sql`(${customers.lastOrderAt} is null or ${customers.lastOrderAt} < now() - make_interval(days => ${r.inactiveDays}))` : undefined,
);
export const segmentCount = async (r: SegmentRules) => (await db().select({ n: count() }).from(customers).where(inSegment(r)))[0]!.n;
/** Ids in id order, so a campaign can split them into batches. */
export const segmentCustomerIds = async (r: SegmentRules) =>
  (await db().select({ id: customers.id }).from(customers).where(inSegment(r)).orderBy(customers.id)).map((c) => c.id);
/** Phones of the given customers who still allow marketing. */
export const marketingPhones = async (ids: string[]) =>
  ids.length ? db().select({ id: customers.id, phone: customers.phone }).from(customers).where(and(inArray(customers.id, ids), eq(customers.marketingConsent, true), isNull(customers.deletedAt))) : [];
/** An active coupon's code, for campaign messages. */
export const activeCouponCode = async (id: string) =>
  (await db().select({ code: coupons.code }).from(coupons).where(and(eq(coupons.id, id), eq(coupons.status, 'active'))))[0]?.code ?? null;

/** Profile and saved addresses for a DPDP export, or null if the account is gone. */
export async function customerData(id: string) {
  const [c] = await db().select().from(customers).where(eq(customers.id, id));
  if (!c || c.deletedAt) return null;
  const rows = await db().select(addressCols).from(addresses).where(eq(addresses.customerId, id)).orderBy(addresses.createdAt);
  return {
    profile: { id: c.id, phone: c.phone, name: c.name, email: c.email, marketingConsent: c.marketingConsent, createdAt: c.createdAt.toISOString() },
    addresses: rows.map(toAddress),
  };
}

/**
 * DPDP delete (LLD 3.6): hashes the phone, clears name and email, withdraws consent, and removes addresses and
 * device tokens. Order totals stay for tax. Logging in again with the same phone makes a new, empty account.
 */
export async function anonymiseCustomer(id: string) {
  const [c] = await db().select({ phone: customers.phone }).from(customers).where(and(eq(customers.id, id), isNull(customers.deletedAt)));
  if (!c) return;
  await db().delete(addresses).where(eq(addresses.customerId, id));
  await db().delete(deviceTokens).where(eq(deviceTokens.customerId, id));
  const now = new Date();
  await db().update(customers).set({
    phone: `deleted:${createHash('sha256').update(c.phone).digest('hex')}`, name: null, email: null, marketingConsent: false, consentAt: now, deletedAt: now, updatedAt: now,
  }).where(eq(customers.id, id));
}
