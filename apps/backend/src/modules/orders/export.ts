import { desc, eq, inArray } from 'drizzle-orm';
import { db } from '../platform/platform.public.js';
import { orderItems, orders } from './schema.js';

/** A customer's orders with their lines, for a DPDP export; runs in the brand transaction. */
export async function ordersForExport(customerId: string) {
  const os = await db().select().from(orders).where(eq(orders.customerId, customerId)).orderBy(desc(orders.createdAt));
  const lines = os.length ? await db().select().from(orderItems).where(inArray(orderItems.orderId, os.map((o) => o.id))) : [];
  return os.map((o) => ({
    id: o.id, number: o.number, type: o.type, status: o.status, createdAt: o.createdAt.toISOString(), totalPaise: o.totalPaise, address: o.addressSnapshot ?? null,
    items: lines.filter((l) => l.orderId === o.id).map((l) => ({ name: l.name, qty: l.qty, lineTotalPaise: l.lineTotalPaise })),
  }));
}
