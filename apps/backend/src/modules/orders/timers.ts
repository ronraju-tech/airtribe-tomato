import { eq, sql } from 'drizzle-orm';
import { reconcilePayment } from '../payments/payments.public.js';
import { db, emit, enqueue, every, platformDb, RETRIES, subscribe, defineHandler, withBrand } from '../platform/platform.public.js';
import { getBrandSettings } from '../tenant/tenant.public.js';
import { orders, ratings } from './schema.js';
import { transition } from './transitions.js';

/*
 * Order timers (LLD 5.2): deterministic job ids so scheduling twice is a no-op, handlers that re-read the order
 * and do nothing if it moved on, and a one-minute sweeper for anything past its deadline whose job went dead.
 */
export const PAY_TIMEOUT_MS = 15 * 60_000;
export const ACCEPT_ALERT_MS = 90_000;
const acceptTimeoutMs = async (brandId: string) => Number((await getBrandSettings(brandId)).acceptTimeoutS ?? 180) * 1000;

type TimerPayload = { orderId: string; brandId: string };
const status = async (orderId: string) => (await db().select({ s: orders.status }).from(orders).where(eq(orders.id, orderId)))[0]?.s;

/** Payment timer: ask the gateway once, then cancel if still unpaid. */
export async function expireIfUnpaid(orderId: string) {
  if ((await status(orderId)) !== 'PENDING_PAYMENT') return;
  if (await reconcilePayment(orderId)) return;
  await transition(orderId, 'expirePayment', { type: 'system' }, { reason: 'PAYMENT_TIMEOUT' });
}

/** 90 s alert: Notifications and the console escalate on this event. */
export async function alertIfNotAccepted(orderId: string) {
  if ((await status(orderId)) === 'PLACED') await emit('order.accept_alert', orderId, { orderId });
}

/** Accept timer: auto-reject; order.rejected drives the refund and coupon release. */
export async function rejectIfNotAccepted(orderId: string) {
  if ((await status(orderId)) === 'PLACED') await transition(orderId, 'reject', { type: 'system' }, { reason: 'NOT_ACCEPTED' });
}

const timer = (name: string, fn: (orderId: string) => Promise<void>) =>
  defineHandler<TimerPayload>(name, RETRIES.timers, (p) => withBrand(p.brandId, () => fn(p.orderId)));
timer('orders.pay-timer', expireIfUnpaid);
timer('orders.accept-alert', alertIfNotAccepted);
timer('orders.accept-timer', rejectIfNotAccepted);

export const RATE_AFTER_MS = 30 * 60_000;
/** Rating timer: ask for a rating unless one came in already. */
export async function askForRating(orderId: string) {
  const [r] = await db().select({ id: ratings.orderId }).from(ratings).where(eq(ratings.orderId, orderId));
  if (!r) await emit('order.rate_request', orderId, { orderId });
}
timer('orders.rate-timer', askForRating);

for (const type of ['order.delivered', 'order.completed']) {
  subscribe(type, `orders.start-rate-timer:${type}`, async (e) => {
    await enqueue(`${e.aggregateId}:rate`, 'orders.rate-timer', { orderId: e.aggregateId, brandId: e.brandId! } satisfies TimerPayload, { runAt: new Date(new Date(e.occurredAt).getTime() + RATE_AFTER_MS) });
  });
}

/** Called by PlaceOrder for an online order, in its transaction. */
export async function schedulePaymentTimer(orderId: string, brandId: string, now = new Date()) {
  await enqueue(`${orderId}:pay`, 'orders.pay-timer', { orderId, brandId }, { runAt: new Date(now.getTime() + PAY_TIMEOUT_MS) });
}

subscribe<{ orderId: string }>('order.placed', 'orders.start-accept-timers', async (e) => {
  const placedAt = new Date(e.occurredAt).getTime();
  const p: TimerPayload = { orderId: e.aggregateId, brandId: e.brandId! };
  await enqueue(`${p.orderId}:accept-alert`, 'orders.accept-alert', p, { runAt: new Date(placedAt + ACCEPT_ALERT_MS) });
  await enqueue(`${p.orderId}:accept`, 'orders.accept-timer', p, { runAt: new Date(placedAt + (await acceptTimeoutMs(p.brandId))) });
});

/** Runs overdue timers directly; a minute of grace keeps it behind the normal jobs. */
export async function sweepOverdueOrders(limit = 100) {
  const { rows } = await platformDb().execute<{ id: string; brand_id: string; status: string }>(sql`
    select o.id, o.brand_id, o.status from orders.orders o join tenant.brands b on b.id = o.brand_id
    where (o.status = 'PENDING_PAYMENT' and o.created_at < now() - make_interval(secs => ${PAY_TIMEOUT_MS / 1000 + 60}))
       or (o.status = 'PLACED' and (select max(e.at) from orders.order_events e where e.order_id = o.id and e.to_status = 'PLACED')
           < now() - make_interval(secs => coalesce((b.settings->>'acceptTimeoutS')::int, 180) + 60))
    limit ${limit}`);
  for (const r of rows) await withBrand(r.brand_id, () => (r.status === 'PENDING_PAYMENT' ? expireIfUnpaid(r.id) : rejectIfNotAccepted(r.id)));
  return rows.length;
}
every('orders.sweep', 60_000, sweepOverdueOrders);
