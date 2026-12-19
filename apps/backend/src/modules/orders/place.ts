import type { PlaceOrderRequest, PlacedOrder, z } from '@airtribe/contracts';
import { v7 as uuidv7 } from 'uuid';
import { getItemsForPricing } from '../catalogue/catalogue.public.js';
import { findCoupon, holdCoupon } from '../crm/crm.public.js';
import { getOutlet, outletStatusNow } from '../outlets/outlets.public.js';
import { startPayment } from '../payments/payments.public.js';
import { ctx, db, DomainError, emit } from '../platform/platform.public.js';
import { useQuote } from '../pricing/pricing.public.js';
import { getBrandSettings, nextOrderNumber } from '../tenant/tenant.public.js';
import { orderEvents, orderItems, orders } from './schema.js';

/**
 * PlaceOrder (LLD 5.3), in the request transaction behind the Idempotency-Key: verify and spend the quote,
 * re-check the outlet and stock, number the order, write it with its lines, hold the coupon, then either
 * place it (COD) or open the gateway order (online).
 */
export async function placeOrder(req: z.infer<typeof PlaceOrderRequest>, customerId: string, idempotencyKey: string, now = new Date()): Promise<PlacedOrder> {
  const brandId = ctx()!.brandId!;
  const q = await useQuote(req.quoteId, req.signature, now);
  const { request, address, priced } = q.payload;
  // A guest quote has no coupon checks behind it; another customer's quote is never ours.
  if (q.customerId ? q.customerId !== customerId : priced.couponCode) throw new DomainError('QUOTE_CHANGED', 'Get a new quote now that you are signed in');
  if (request.type === 'delivery' && !address) throw new DomainError('VALIDATION_FAILED', 'Delivery orders need a saved address; quote with addressId');

  const outlet = await getOutlet(request.outletId);
  if ((await outletStatusNow(outlet.id, now)) !== 'open') throw new DomainError('OUTLET_CLOSED', 'The outlet is closed right now');
  if (req.paymentMethod === 'cod' && !outlet.codEnabled) throw new DomainError('VALIDATION_FAILED', 'Cash on delivery is not available at this outlet');

  const items = await getItemsForPricing(outlet.id, request.items.map((l) => l.itemId), now);
  const lines = request.items.map((l, i) => {
    const it = items.get(l.itemId);
    const mods = (l.modifierIds ?? []).map((id) => it?.modifiers.find((m: { id: string }) => m.id === id));
    if (!it || !it.available || !it.inStock || mods.some((m) => !m?.inStock)) {
      throw new DomainError('ITEM_OUT_OF_STOCK', `${it?.name ?? 'An item'} is no longer available`, { itemId: l.itemId });
    }
    const p = priced.lines[i]!;
    return { it, p, mods: mods.map((m) => ({ id: m!.id, name: m!.name, pricePaise: m!.pricePaise })) };
  });

  const { number, gatewayAccountId } = await nextOrderNumber();
  const coupon = priced.couponCode ? await findCoupon(priced.couponCode) : null;
  const id = uuidv7();
  const status = req.paymentMethod === 'cod' ? 'PLACED' : 'PENDING_PAYMENT';
  await db().insert(orders).values({
    id, brandId, outletId: outlet.id, customerId, number, type: request.type, status, paymentMethod: req.paymentMethod,
    addressSnapshot: address, subtotalPaise: priced.subtotalPaise, discountPaise: priced.discountPaise, packagingPaise: priced.packagingPaise,
    deliveryFeePaise: priced.deliveryFeePaise, taxPaise: priced.taxPaise, totalPaise: priced.totalPaise,
    quoteId: q.id, couponId: coupon?.id ?? null, customerNote: req.customerNote ?? null, idempotencyKey,
  });
  await db().insert(orderItems).values(lines.map(({ it, p, mods }) => ({
    id: uuidv7(), brandId, orderId: id, itemId: it.id, name: it.name, unitPricePaise: p.unitPricePaise, modifiers: mods,
    qty: p.qty, taxRateBp: p.taxRateBp, lineTotalPaise: p.lineTotalPaise,
  })));
  await db().insert(orderEvents).values({ brandId, orderId: id, fromStatus: null, toStatus: status, actorType: 'customer', actorId: customerId });
  if (coupon) await holdCoupon({ couponId: coupon.id, customerId, orderId: id, discountPaise: priced.discountPaise });

  if (status === 'PLACED') {
    await emit('order.placed', id, { orderId: id, outletId: outlet.id, customerId, from: null, to: status, reason: null });
    return { orderId: id, number, status, payment: null };
  }
  // shortcut: platform fee as a brand setting (basis points, default 0) until the fee model is settled (HLD open question 1).
  const feeBp = Number((await getBrandSettings(brandId)).platformFeeBp ?? 0);
  const payment = await startPayment({ brandId, orderId: id, amountPaise: priced.totalPaise, linkedAccountId: gatewayAccountId, platformFeePaise: Math.round((priced.totalPaise * feeBp) / 10_000) });
  // shortcut: the 15 minute payment timer arrives with T29; until then unpaid orders stay PENDING_PAYMENT.
  return { orderId: id, number, status, payment };
}
