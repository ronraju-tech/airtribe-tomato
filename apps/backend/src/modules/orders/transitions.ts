import { and, eq, inArray, type SQL } from 'drizzle-orm';
import { db, DomainError, emit } from '../platform/platform.public.js';
import { refusal, RULES, TERMINAL, type ActorType, type OrderAction, type OrderStatus } from './domain/machine.js';
import { orderEvents, orders, type OrderRow } from './schema.js';

export type Actor = { type: ActorType; id?: string | null };
export type TransitionOpts = { reason?: string | null; expectedVersion?: number; prepTimeMin?: number; now?: Date };

/** Columns an action stamps besides status. */
function stamps(action: OrderAction, actor: Actor, o: TransitionOpts): Partial<OrderRow> {
  const now = o.now ?? new Date();
  switch (RULES[action].to as OrderStatus) {
    case 'ACCEPTED': return { acceptedAt: now, ...(o.prepTimeMin ? { prepTimeMin: o.prepTimeMin } : {}) };
    case 'READY': return { readyAt: now };
    case 'DELIVERED': case 'COMPLETED': return { completedAt: now };
    case 'CANCELLED': case 'REJECTED': return { cancelReason: o.reason ?? null, cancelledBy: actor.type };
    default: return {};
  }
}

/**
 * The only way an order changes status (LLD 5.1): one conditional update, an order_events row and an outbox event,
 * all in the caller's transaction. Two racing actors can't both win; repeating a transition that already happened is a no-op.
 */
export async function transition(orderId: string, action: OrderAction, actor: Actor, opts: TransitionOpts = {}): Promise<OrderRow> {
  const rule = RULES[action];
  const [current] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!current) throw new DomainError('NOT_FOUND', 'Order not found');
  if (current.status === rule.to) return current;
  const why = refusal(action, current, actor.type, opts.reason);
  if (why) throw new DomainError('INVALID_TRANSITION', why, { status: current.status });
  if (opts.expectedVersion !== undefined && opts.expectedVersion !== current.version) {
    throw new DomainError('VERSION_CONFLICT', 'The order changed; reload it', { version: current.version });
  }

  const where: SQL[] = [eq(orders.id, orderId), inArray(orders.status, rule.from as OrderStatus[]), eq(orders.version, current.version)];
  const [next] = await db().update(orders)
    .set({ status: rule.to, version: current.version + 1, ...stamps(action, actor, opts) })
    .where(and(...where)).returning();
  if (!next) {
    // Someone else moved it between our read and write: succeed if they did what we wanted, else report the race.
    const [now] = await db().select().from(orders).where(eq(orders.id, orderId));
    if (now?.status === rule.to) return now;
    throw new DomainError('VERSION_CONFLICT', 'The order changed; reload it', { status: now?.status, version: now?.version });
  }

  await db().insert(orderEvents).values({
    brandId: next.brandId, orderId, fromStatus: current.status, toStatus: next.status, actorType: actor.type, actorId: actor.id ?? null, reason: opts.reason ?? null,
  });
  if (rule.event) await emit(rule.event, orderId, { orderId, outletId: next.outletId, customerId: next.customerId, totalPaise: next.totalPaise, from: current.status, to: next.status, reason: opts.reason ?? null });
  return next;
}

const FORCED = { CANCELLED: 'order.cancelled', DELIVERED: 'order.delivered', COMPLETED: 'order.completed' } as const;
/**
 * Support override (LLD 4.6): moves an open order to an end state outside the normal rules, with the same event
 * as the normal path so refunds, coupons, invoices and notifications follow. The caller audits it.
 */
export async function forceStatus(orderId: string, to: keyof typeof FORCED, actor: Actor, reason: string) {
  const [current] = await db().select().from(orders).where(eq(orders.id, orderId)).for('update');
  if (!current) throw new DomainError('NOT_FOUND', 'Order not found');
  if (TERMINAL.includes(current.status)) throw new DomainError('INVALID_TRANSITION', `The order is already ${current.status}`, { status: current.status });
  if ((to === 'DELIVERED' && current.type !== 'delivery') || (to === 'COMPLETED' && current.type !== 'takeaway')) {
    throw new DomainError('INVALID_TRANSITION', `A ${current.type} order cannot be ${to}`);
  }
  const ended = to === 'CANCELLED' ? { cancelReason: reason, cancelledBy: actor.type } : { completedAt: new Date() };
  const [next] = await db().update(orders).set({ status: to, version: current.version + 1, ...ended }).where(eq(orders.id, orderId)).returning();
  await db().insert(orderEvents).values({ brandId: next!.brandId, orderId, fromStatus: current.status, toStatus: to, actorType: actor.type, actorId: actor.id ?? null, reason });
  await emit(FORCED[to], orderId, { orderId, outletId: next!.outletId, customerId: next!.customerId, totalPaise: next!.totalPaise, from: current.status, to, reason });
  return { before: current.status, after: to };
}
