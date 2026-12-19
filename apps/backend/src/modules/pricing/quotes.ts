import type { Quote, QuoteRequest, z } from '@airtribe/contracts';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { config } from '../../config.js';
import { getItemsForPricing } from '../catalogue/catalogue.public.js';
import { customerCouponStats, findCoupon, getAddress } from '../crm/crm.public.js';
import { findServingOutlet, outletStatusNow } from '../outlets/outlets.public.js';
import { ctx, db, DomainError } from '../platform/platform.public.js';
import { getBrandSettings } from '../tenant/tenant.public.js';
import { price, PricingError, type Priced } from './domain/price.js';
import { quotes } from './schema.js';


const QUOTE_TTL_MS = 10 * 60_000;
const sign = (id: string, total: number, expiresAt: string) =>
  createHmac('sha256', config().QUOTE_SECRET ?? config().OTP_SECRET).update(`${id}|${total}|${expiresAt}`).digest('base64url');

/** Prices a cart against live catalogue rows and stores the result for 10 minutes (LLD 5.5). */
export async function createQuote(req: z.infer<typeof QuoteRequest>, customerId: string | null, now = new Date()): Promise<Quote> {
  if (req.addressId && !customerId) throw new DomainError('UNAUTHENTICATED', 'Sign in to use a saved address');
  // The address is copied into the quote so the order keeps it even if the customer edits it later.
  const address = req.addressId ? await getAddress(customerId!, req.addressId) : null;
  const dropAt = address?.location ?? req.deliverTo;
  const settings = await getBrandSettings(ctx()!.brandId!);
  const items = await getItemsForPricing(req.outletId, req.items.map((i) => i.itemId), now);
  const coupon = req.couponCode ? await findCoupon(req.couponCode) : null;
  if (req.couponCode && !coupon) throw new DomainError('COUPON_INVALID', 'Coupon code not found');
  const customer = customerId && coupon ? await customerCouponStats(customerId, coupon.id) : customerId ? { orderCount: 0, couponUses: 0 } : null;

  const run = (deliveryFeePaise: number) => price({
    outletId: req.outletId, lines: req.items, items, deliveryFeePaise, now,
    deliveryTaxBp: Number(settings.deliveryTaxBp ?? 0),
    packaging: typeof settings.packagingFlatPaise === 'number' ? { mode: 'flat', paise: settings.packagingFlatPaise } : { mode: 'per_item' },
    coupon: coupon && { ...coupon, outletIds: coupon.outletIds ?? null }, customer,
  });
  let priced: Priced;
  let etaMin: number | null = null;
  try {
    if (req.type === 'takeaway') {
      if ((await outletStatusNow(req.outletId, now)) !== 'open') throw new DomainError('OUTLET_CLOSED', 'The outlet is closed right now');
      priced = run(0);
    } else {
      // The zone fee can depend on the subtotal (free above a value), so price once for the subtotal, then with the fee.
      const subtotal = run(0).subtotalPaise;
      const s = await findServingOutlet(dropAt!, subtotal, now, req.outletId);
      if (subtotal < s.minOrderPaise) throw new DomainError('BELOW_MIN_ORDER', 'Order is below the minimum for this area', { minOrderPaise: s.minOrderPaise });
      etaMin = s.etaMin;
      priced = run(s.deliveryFeePaise);
    }
  } catch (e) {
    if (e instanceof PricingError) throw new DomainError(e.code, e.message, e.details);
    throw e;
  }

  const id = uuidv7();
  const expiresAt = new Date(now.getTime() + QUOTE_TTL_MS);
  await db().insert(quotes).values({ id, brandId: ctx()!.brandId!, outletId: req.outletId, customerId, payload: { request: req, address, priced, etaMin }, totalPaise: priced.totalPaise, expiresAt });
  const exp = expiresAt.toISOString();
  return {
    quoteId: id, expiresAt: exp,
    lines: priced.lines.map(({ itemId, name, qty, modifierIds, unitPricePaise, lineTotalPaise }) => ({ itemId, name, qty, modifierIds, unitPricePaise, lineTotalPaise })),
    subtotalPaise: priced.subtotalPaise, discountPaise: priced.discountPaise, packagingPaise: priced.packagingPaise,
    deliveryFeePaise: priced.deliveryFeePaise, taxPaise: priced.taxPaise, totalPaise: priced.totalPaise,
    couponCode: priced.couponCode, etaMin, signature: sign(id, priced.totalPaise, exp),
  };
}

/** Checks a quote's signature and expiry and that it is unused (for order creation, LLD 5.5). Locks the row. */
export async function verifyQuote(quoteId: string, signature: string, now = new Date()) {
  const [q] = await db().select().from(quotes).where(and(eq(quotes.id, quoteId), isNull(quotes.usedAt), gt(quotes.expiresAt, now))).for('update');
  if (!q) throw new DomainError('QUOTE_EXPIRED', 'This quote has expired or was already used');
  const want = Buffer.from(sign(q.id, q.totalPaise, q.expiresAt.toISOString()));
  const got = Buffer.from(signature);
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw new DomainError('QUOTE_CHANGED', 'Quote signature does not match');
  return q;
}

/** Verifies a quote and marks it used, so it can back exactly one order. */
export async function useQuote(quoteId: string, signature: string, now = new Date()) {
  const q = await verifyQuote(quoteId, signature, now);
  await db().update(quotes).set({ usedAt: now }).where(eq(quotes.id, q.id));
  return q;
}

/** The priced cart a quote was issued with (for invoices). */
export async function quotePriced(quoteId: string) {
  const [q] = await db().select({ payload: quotes.payload }).from(quotes).where(eq(quotes.id, quoteId));
  return (q?.payload as { priced: Priced } | undefined)?.priced ?? null;
}
