import type { ConsoleOrder, ConsoleOrderDetail, OrderDelivery } from '@airtribe/contracts';
import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { getCustomer } from '../crm/crm.public.js';
import { getOutlet } from '../outlets/outlets.public.js';
import { db, DomainError } from '../platform/platform.public.js';
import { deliveryFor } from './delivery.js';
import { TERMINAL } from './domain/machine.js';
import { orderEvents, orderItems, orders, type OrderRow } from './schema.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;

async function withItems(rows: OrderRow[]): Promise<ConsoleOrder[]> {
  const ids = rows.map((o) => o.id);
  // One after another: inside withBrand these share one connection.
  const lines = ids.length ? await db().select().from(orderItems).where(inArray(orderItems.orderId, ids)) : [];
  const deliveries = await deliveryFor(ids);
  const modes = new Map<string, string>();
  for (const id of new Set(rows.map((o) => o.outletId))) modes.set(id, (await getOutlet(id)).deliveryMode);
  return rows.map((o) => ({
    id: o.id, number: o.number, type: o.type, status: o.status, paymentMethod: o.paymentMethod, totalPaise: o.totalPaise,
    createdAt: o.createdAt.toISOString(), acceptedAt: iso(o.acceptedAt), readyAt: iso(o.readyAt), prepTimeMin: o.prepTimeMin,
    customerNote: o.customerNote, version: o.version,
    delivery: deliveries.get(o.id) ?? null,
    ownRider: o.type === 'delivery' && (modes.get(o.outletId) === 'own' || isOwnRider(deliveries.get(o.id))),
    items: lines.filter((l) => l.orderId === o.id).map((l) => ({ name: l.name, qty: l.qty, modifiers: l.modifiers.map((m) => m.name) })),
  }));
}

/** The order if it belongs to this outlet, else NOT_FOUND (outlet scope for order routes). */
export async function outletOrder(outletId: string, orderId: string) {
  const [o] = await db().select().from(orders).where(and(eq(orders.id, orderId), eq(orders.outletId, outletId)));
  if (!o) throw new DomainError('NOT_FOUND', 'Order not found');
  return o;
}

const isOwnRider = (d: OrderDelivery | undefined) => d?.partner === 'own' && ['assigned', 'picked_up'].includes(d.status);

export const consoleOrder = async (o: OrderRow) => (await withItems([o]))[0]!;

/** Paid orders the kitchen still has to finish; unpaid online orders stay out of the inbox. */
export async function inbox(outletId: string) {
  const rows = await db().select().from(orders)
    .where(and(eq(orders.outletId, outletId), notInArray(orders.status, [...TERMINAL, 'PENDING_PAYMENT'])))
    .orderBy(desc(orders.createdAt)).limit(200);
  return { items: await withItems(rows), nextCursor: null };
}

const mask = (phone: string) => `${phone.slice(0, 3)}******${phone.slice(-4)}`;

export async function orderDetail(outletId: string, orderId: string): Promise<ConsoleOrderDetail> {
  const o = await outletOrder(outletId, orderId);
  const [c, events] = await Promise.all([
    getCustomer(o.customerId),
    db().select().from(orderEvents).where(eq(orderEvents.orderId, o.id)).orderBy(asc(orderEvents.id)),
  ]);
  const a = o.addressSnapshot as { line1: string; line2?: string | null; landmark?: string | null; pincode?: string | null } | null;
  return {
    ...(await consoleOrder(o)),
    customer: { firstName: c?.name?.split(' ')[0] ?? null, phoneMasked: c ? mask(c.phone) : '' },
    address: a && { line1: a.line1, line2: a.line2 ?? null, landmark: a.landmark ?? null, pincode: a.pincode ?? null },
    timeline: events.map((e) => ({ status: e.toStatus, at: e.at.toISOString(), actorType: e.actorType, reason: e.reason })),
  };
}

/** One IST day's counts and sales (delivered and collected orders). */
export async function daySummary(outletId: string, date: string) {
  const [r] = await db().select({
    orders: sql<number>`count(*) filter (where ${orders.status} <> 'PENDING_PAYMENT')::int`,
    open: sql<number>`count(*) filter (where ${orders.status} in ('PLACED','ACCEPTED','RIDER_ASSIGNED','READY','PICKED_UP'))::int`,
    completed: sql<number>`count(*) filter (where ${orders.status} in ('DELIVERED','COMPLETED'))::int`,
    rejected: sql<number>`count(*) filter (where ${orders.status} = 'REJECTED')::int`,
    cancelled: sql<number>`count(*) filter (where ${orders.status} = 'CANCELLED')::int`,
    salesPaise: sql<number>`coalesce(sum(${orders.totalPaise}) filter (where ${orders.status} in ('DELIVERED','COMPLETED')), 0)::bigint`,
  }).from(orders).where(and(eq(orders.outletId, outletId), sql`(${orders.createdAt} at time zone 'Asia/Kolkata')::date = ${date}::date`));
  return { date, ...r!, salesPaise: Number(r!.salesPaise) };
}

export const todayIst = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Who may follow an order live: its customer. Null if the order isn't in this brand. */
export async function orderOwner(orderId: string) {
  const [o] = await db().select({ customerId: orders.customerId, outletId: orders.outletId, number: orders.number, paymentMethod: orders.paymentMethod }).from(orders).where(eq(orders.id, orderId));
  return o ?? null;
}
