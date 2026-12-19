import { eq } from 'drizzle-orm';
import { db, DomainError, emit, logger } from '../platform/platform.public.js';
import { orders, type OrderRow } from './schema.js';
import { transition } from './transitions.js';

/**
 * A captured payment for an order (LLD 5.3). Places it if it is still waiting and the amount matches; a payment
 * that lands on a cancelled order asks Payments for a full refund. Repeats are no-ops.
 */
export async function markPaid(orderId: string, amountPaise: number, paymentId: string): Promise<OrderRow> {
  const [o] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!o) throw new DomainError('NOT_FOUND', 'Order not found');
  if (o.status === 'PENDING_PAYMENT') {
    if (amountPaise === o.totalPaise) return transition(orderId, 'markPaid', { type: 'gateway' });
    logger.error({ orderId, amountPaise, totalPaise: o.totalPaise }, 'captured amount does not match order total');
    await emit('payment.mismatch', orderId, { orderId, paymentId, amountPaise, totalPaise: o.totalPaise });
  } else if (o.status === 'CANCELLED') {
    await emit('payment.refund_needed', orderId, { orderId, paymentId, amountPaise, reason: 'CAPTURED_AFTER_CANCEL' });
  }
  return o;
}
