import { and, eq, sql } from 'drizzle-orm';
import { markPaid } from '../orders/orders.public.js';
import { db, DomainError, emit, logger, platformDb, withBrand } from '../platform/platform.public.js';
import { paymentProvider } from './payments.js';
import { applyRefundWebhook } from './refunds.js';
import type { PaymentEvent } from './ports.js';
import { payments } from './schema.js';

/** Applies a gateway event to its payment row and the order, in a brand transaction. Repeats are no-ops. */
export async function applyPaymentEvent(e: Extract<PaymentEvent, { kind: 'captured' | 'failed' }>) {
  const [p] = await db().select().from(payments).where(eq(payments.providerOrderId, e.providerOrderId)).for('update');
  if (!p) throw new DomainError('NOT_FOUND', 'Payment not found');
  if (p.status === 'captured') return p;
  if (e.kind === 'failed') {
    await db().update(payments).set({ status: 'failed', providerPaymentId: e.providerPaymentId, failureCode: e.failureCode }).where(eq(payments.id, p.id));
    await emit('payment.failed', p.orderId, { orderId: p.orderId, paymentId: p.id, failureCode: e.failureCode });
    return p;
  }
  await db().update(payments).set({ status: 'captured', providerPaymentId: e.providerPaymentId, method: e.method, capturedAt: new Date() }).where(eq(payments.id, p.id));
  await emit('payment.captured', p.orderId, { orderId: p.orderId, paymentId: p.id, amountPaise: e.amountPaise });
  await markPaid(p.orderId, e.amountPaise, p.id);
  return p;
}

/**
 * Checkout success callback (LLD 4.3): a valid signature places the order before the webhook arrives.
 * shortcut: trusts the signature as a capture because Razorpay orders are auto-capture; fetchPayment first if that changes.
 */
export async function confirmCheckout(orderId: string, i: { razorpayOrderId: string; razorpayPaymentId: string; signature: string }) {
  const [p] = await db().select().from(payments).where(and(eq(payments.orderId, orderId), eq(payments.providerOrderId, i.razorpayOrderId)));
  if (!p || !paymentProvider().verifyCheckout({ providerOrderId: i.razorpayOrderId, providerPaymentId: i.razorpayPaymentId, signature: i.signature })) {
    throw new DomainError('VALIDATION_FAILED', 'Payment signature does not match');
  }
  await applyPaymentEvent({ kind: 'captured', providerOrderId: i.razorpayOrderId, providerPaymentId: i.razorpayPaymentId, amountPaise: p.amountPaise, method: null });
}

/** Worker side of POST /v1/hooks/razorpay: processes one inbox row once. */
export async function processWebhook(provider: string, eventId: string) {
  const { rows: [row] } = await platformDb().execute<{ payload: unknown; processed_at: Date | null }>(sql`
    select payload, processed_at from platform.webhook_inbox where provider = ${provider} and event_id = ${eventId}`);
  if (!row || row.processed_at) return;
  const e = paymentProvider().parseWebhook(row.payload);
  if (e.kind === 'refund_processed' || e.kind === 'refund_failed') {
    await applyRefundWebhook(e);
  } else if (e.kind !== 'ignored') {
    const { rows: [owner] } = await platformDb().execute<{ brand_id: string }>(sql`select brand_id from payments.payments where provider_order_id = ${e.providerOrderId}`);
    if (owner) await withBrand(owner.brand_id, () => applyPaymentEvent(e));
    else logger.warn({ provider, eventId, providerOrderId: e.providerOrderId }, 'webhook for an unknown gateway order');
  }
  await platformDb().execute(sql`update platform.webhook_inbox set processed_at = now() where provider = ${provider} and event_id = ${eventId}`);
}

/** Asks the gateway once whether an unpaid order was paid after all, and applies it if so (payment timer, LLD 5.2). */
export async function reconcilePayment(orderId: string): Promise<boolean> {
  const [p] = await db().select().from(payments).where(eq(payments.orderId, orderId));
  if (!p?.providerOrderId) return false;
  if (p.status === 'captured') return true;
  const r = await paymentProvider().fetchPayment(p.providerOrderId);
  if (!r.captured) return false;
  await applyPaymentEvent({ kind: 'captured', providerOrderId: p.providerOrderId, providerPaymentId: r.providerPaymentId!, amountPaise: r.amountPaise, method: null });
  return true;
}
