import type { Address, OrderDelivery } from '@airtribe/contracts';
import { eq } from 'drizzle-orm';
import { db, DomainError } from '../platform/platform.public.js';
import { orderItems, orders } from './schema.js';
import { transition } from './transitions.js';

/** What the Delivery module needs to book a rider. */
export async function orderForDelivery(orderId: string) {
  const [o] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!o) return null;
  const items = await db().select({ name: orderItems.name, qty: orderItems.qty }).from(orderItems).where(eq(orderItems.orderId, orderId));
  return { ...o, address: o.addressSnapshot as Address | null, itemsSummary: items.map((i) => `${i.qty} x ${i.name}`).join(', ') };
}

/**
 * Moves the order with the rider (LLD 5.1). RIDER_ASSIGNED only from ACCEPTED, so a kitchen that already marked
 * READY stays READY; a missed pickup update is filled in before delivered. A refused move is not an error here.
 */
export async function applyDeliveryUpdate(orderId: string, status: 'assigned' | 'picked_up' | 'delivered') {
  const actor = { type: 'partner' as const };
  const steps = status === 'assigned' ? (['riderAssigned'] as const) : status === 'picked_up' ? (['pickedUp'] as const) : (['pickedUp', 'delivered'] as const);
  for (const action of steps) {
    try {
      await transition(orderId, action, actor);
    } catch (e) {
      if (!(e instanceof DomainError && e.code === 'INVALID_TRANSITION')) throw e;
    }
  }
}

type DeliveryLookup = (orderIds: string[]) => Promise<Map<string, OrderDelivery>>;
// Set by the Delivery module when it loads: it imports orders, so orders can't import it back.
let lookup: DeliveryLookup = async () => new Map();
export const setDeliveryLookup = (fn: DeliveryLookup) => { lookup = fn; };
/** The latest rider job per order. */
export const deliveryFor = (orderIds: string[]) => (orderIds.length ? lookup(orderIds) : Promise.resolve(new Map<string, OrderDelivery>()));
