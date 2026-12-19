import { and, eq, ne, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { db, defineHandler, DomainError, emit, enqueue, platformDb, ProviderError, RETRIES, withBrand } from '../platform/platform.public.js';
import { paymentProvider } from './payments.js';
import type { PaymentEvent } from './ports.js';
import { payments, refunds } from './schema.js';

export type RefundRequest = { orderId: string; amountPaise?: number; reason: string; actor: { type: string; id?: string | null }; idempotencyKey: string };

/**
 * Asks for a refund (LLD 5.5), in the caller's brand transaction. Without amountPaise it refunds whatever is left.
 * Guard: refunds that haven't failed never exceed the captured amount. Returns null when nothing was paid online.
 * The gateway call runs in the worker; a repeated idempotency key returns the first refund.
 */
export async function requestRefund(r: RefundRequest) {
  const [dup] = await db().select().from(refunds).where(eq(refunds.idempotencyKey, r.idempotencyKey));
  if (dup) return dup;
  const [p] = await db().select().from(payments).where(and(eq(payments.orderId, r.orderId), eq(payments.status, 'captured'))).for('update');
  if (!p) return null;
  const [{ done }] = await db().select({ done: sql<number>`coalesce(sum(${refunds.amountPaise}), 0)::bigint` }).from(refunds)
    .where(and(eq(refunds.paymentId, p.id), ne(refunds.status, 'failed'))) as [{ done: number }];
  const left = p.amountPaise - Number(done);
  const amount = r.amountPaise ?? left;
  if (amount <= 0 && r.amountPaise === undefined) return null;
  if (amount <= 0 || amount > left) throw new DomainError('REFUND_EXCEEDS_CAPTURED', 'Refund is more than what is left of the payment', { leftPaise: left });
  const [row] = await db().insert(refunds).values({
    id: uuidv7(), brandId: p.brandId, paymentId: p.id, orderId: r.orderId, amountPaise: amount, reason: r.reason,
    actorType: r.actor.type, actorId: r.actor.id ?? null, status: 'requested', idempotencyKey: r.idempotencyKey,
  }).returning();
  await enqueue(`refund:${row!.id}`, 'payments.refund', { refundId: row!.id, brandId: p.brandId });
  return row!;
}

/** Worker: sends a requested refund to the gateway once. */
async function sendRefund(refundId: string) {
  const [r] = await db().select().from(refunds).where(eq(refunds.id, refundId));
  if (!r || r.status !== 'requested' || r.providerRefundId) return;
  const [p] = await db().select().from(payments).where(eq(payments.id, r.paymentId));
  const { providerRefundId } = await paymentProvider().refund({ providerPaymentId: p!.providerPaymentId!, amountPaise: r.amountPaise, receipt: r.idempotencyKey });
  await db().update(refunds).set({ providerRefundId }).where(eq(refunds.id, r.id));
}
defineHandler<{ refundId: string; brandId: string }>('payments.refund', RETRIES.webhooks, (j) => withBrand(j.brandId, () => sendRefund(j.refundId)));

/** refund.processed and refund.failed webhooks. Retries until the refund id from the gateway call is stored. */
export async function applyRefundWebhook(e: Extract<PaymentEvent, { kind: 'refund_processed' | 'refund_failed' }>) {
  const { rows: [owner] } = await platformDb().execute<{ brand_id: string }>(sql`select brand_id from payments.refunds where provider_refund_id = ${e.providerRefundId}`);
  if (!owner) throw new ProviderError('razorpay', true, `refund ${e.providerRefundId} not recorded yet`);
  await withBrand(owner.brand_id, async () => {
    const status = e.kind === 'refund_processed' ? 'processed' : 'failed';
    const [r] = await db().update(refunds).set({ status }).where(and(eq(refunds.providerRefundId, e.providerRefundId), eq(refunds.status, 'requested'))).returning();
    if (r) await emit(`refund.${status}`, r.orderId, { orderId: r.orderId, refundId: r.id, amountPaise: r.amountPaise });
  });
}
