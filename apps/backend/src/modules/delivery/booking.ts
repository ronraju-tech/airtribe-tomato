import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { getCustomer } from '../crm/crm.public.js';
import type { OrderDelivery, OwnRiderRequest } from '@airtribe/contracts';
import { applyDeliveryUpdate, orderForDelivery, setDeliveryLookup } from '../orders/orders.public.js';
import { getOutlet } from '../outlets/outlets.public.js';
import { circuitOpen, db, defineHandler, DomainError, emit, enqueue, logger, ProviderError, RETRIES, subscribe, withBrand } from '../platform/platform.public.js';
import { deliveryProvider, deliveryProviders } from './delivery.js';
import type { DeliveryUpdate } from './ports.js';
import { ACTIVE, jobs, riderLocations, type JobRow, type JobStatus } from './schema.js';

/*
 * Rider booking and fallback (LLD 5.4). Every step is a job with a deterministic id, so a repeat is a no-op:
 * book (one per attempt), an assign timer per partner job, and a 30 s poll while the job is active.
 */
export const POLL_MS = 30_000;
const MAX_POLLS = 480; // 4 hours; anything longer is a support case
const RANK: Record<JobStatus, number> = { requested: 0, assigned: 1, arrived_pickup: 2, picked_up: 3, delivered: 4, cancelled: 5, failed: 5 };

type P = { brandId: string; orderId: string };
type JobP = { brandId: string; jobId: string };

const activeJob = async (orderId: string) =>
  (await db().select().from(jobs).where(and(eq(jobs.orderId, orderId), inArray(jobs.status, ACTIVE))))[0];

/** Books the next partner for an accepted delivery order, or emits delivery.exhausted when none is left. */
export async function book(orderId: string) {
  const o = await orderForDelivery(orderId);
  if (!o || o.type !== 'delivery' || !['ACCEPTED', 'RIDER_ASSIGNED', 'READY'].includes(o.status) || (await activeJob(orderId))) return;
  const outlet = await getOutlet(o.outletId);
  if (outlet.deliveryMode !== '3pl') return;

  const tried = await db().select({ partner: jobs.partner }).from(jobs).where(eq(jobs.orderId, orderId)).orderBy(asc(jobs.attempt));
  const attempt = tried.length + 1;
  const configured = [outlet.primaryPartner, outlet.fallbackPartner].filter((k): k is string => !!k);
  const partners = configured.length ? configured : [...deliveryProviders().keys()];
  const key = partners.find((k) => !tried.some((t) => t.partner === k) && deliveryProvider(k) && !circuitOpen(k));
  if (!key) {
    await emit('delivery.exhausted', orderId, { orderId, outletId: o.outletId, attempts: tried.length });
    return;
  }

  const customer = await getCustomer(o.customerId);
  const a = o.address!;
  const jobId = uuidv7();
  const base = { id: jobId, brandId: o.brandId, orderId, outletId: o.outletId, partner: key, attempt };
  try {
    const r = await deliveryProvider(key)!.createJob({
      clientRef: `${orderId}:${attempt}`,
      pickup: { name: outlet.name, phone: outlet.phone ?? '', address: outlet.address, lat: outlet.lat, lng: outlet.lng },
      drop: { name: customer?.name ?? 'Customer', phone: customer?.phone ?? '', address: [a.line1, a.line2, a.landmark, a.pincode].filter(Boolean).join(', '), lat: a.location.lat, lng: a.location.lng },
      orderValuePaise: o.totalPaise,
      codAmountPaise: o.paymentMethod === 'cod' ? o.totalPaise : 0,
      itemsSummary: o.itemsSummary,
      readyAt: new Date((o.acceptedAt ?? new Date()).getTime() + (o.prepTimeMin ?? outlet.prepTimeDefaultMin) * 60_000),
    });
    await db().insert(jobs).values({ ...base, partnerJobId: r.partnerJobId, status: 'requested', quotedFeePaise: r.feePaise ?? null });
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    // The partner is down: record the attempt so the next book skips it.
    logger.warn({ orderId, partner: key, err: e.message }, 'delivery booking failed');
    await db().insert(jobs).values({ ...base, status: 'failed', failureReason: 'BOOKING_FAILED' });
    await enqueue(`${orderId}:book:${attempt + 1}`, 'delivery.book', { brandId: o.brandId, orderId } satisfies P);
    return;
  }
  const now = Date.now();
  await enqueue(`${jobId}:assign`, 'delivery.assign-timer', { brandId: o.brandId, jobId } satisfies JobP, { runAt: new Date(now + outlet.riderAssignTimeoutS * 1000) });
  await enqueue(`${jobId}:poll:1`, 'delivery.poll', { brandId: o.brandId, jobId, n: 1 }, { runAt: new Date(now + POLL_MS) });
}

/** Folds a partner update into the job, the order and the customer's tracking view. Old or repeated updates change nothing. */
export async function applyUpdate(job: JobRow, u: DeliveryUpdate) {
  if (u.location) await db().insert(riderLocations).values({ jobId: job.id, brandId: job.brandId, lat: u.location.lat, lng: u.location.lng, at: u.at });
  const moved = RANK[u.status] > RANK[job.status];
  if (moved) {
    await db().update(jobs).set({
      status: u.status, updatedAt: new Date(),
      riderName: u.rider?.name ?? job.riderName, riderPhoneMasked: u.rider?.phoneMasked ?? job.riderPhoneMasked,
      trackingUrl: u.trackingUrl ?? job.trackingUrl, etaPickupAt: u.etaPickupAt ?? job.etaPickupAt, etaDropAt: u.etaDropAt ?? job.etaDropAt,
      failureReason: u.reason ?? job.failureReason,
    }).where(eq(jobs.id, job.id));
    await emit(`delivery.${u.status}`, job.orderId, { orderId: job.orderId, jobId: job.id, partner: job.partner, reason: u.reason ?? null });
    if (u.status === 'assigned' || u.status === 'picked_up' || u.status === 'delivered') await applyDeliveryUpdate(job.orderId, u.status);
    // Lost before pickup: try the next partner. After pickup it is a support case, never retried (LLD 5.4).
    if ((u.status === 'failed' || u.status === 'cancelled') && RANK[job.status] < RANK.picked_up) {
      await enqueue(`${job.orderId}:book:${job.attempt + 1}`, 'delivery.book', { brandId: job.brandId, orderId: job.orderId } satisfies P);
    }
  }
  if (moved || u.location) {
    await emit('delivery.update', job.orderId, {
      orderId: job.orderId, status: moved ? u.status : job.status, rider: u.rider ?? null, location: u.location ?? null,
      etaDropAt: u.etaDropAt?.toISOString() ?? null, trackingUrl: u.trackingUrl ?? job.trackingUrl ?? null,
    });
  }
}

const loadJob = async (id: string) => (await db().select().from(jobs).where(eq(jobs.id, id)))[0];

export async function poll(jobId: string, n: number) {
  const job = await loadJob(jobId);
  if (!job?.partnerJobId || !ACTIVE.includes(job.status)) return;
  const u = await deliveryProvider(job.partner)?.getStatus(job.partnerJobId);
  if (u) await applyUpdate(job, u);
  const after = await loadJob(jobId);
  if (after && ACTIVE.includes(after.status) && n < MAX_POLLS) {
    await enqueue(`${jobId}:poll:${n + 1}`, 'delivery.poll', { brandId: job.brandId, jobId, n: n + 1 }, { runAt: new Date(Date.now() + POLL_MS) });
  }
}

/** No rider in time: cancel with the partner and move to the next one. */
export async function assignTimeout(jobId: string) {
  const job = await loadJob(jobId);
  if (job?.status !== 'requested') return;
  await cancelWithPartner(job, 'ASSIGN_TIMEOUT');
  await db().update(jobs).set({ status: 'cancelled', failureReason: 'ASSIGN_TIMEOUT', updatedAt: new Date() }).where(eq(jobs.id, jobId));
  await emit('delivery.cancelled', job.orderId, { orderId: job.orderId, jobId, partner: job.partner, reason: 'ASSIGN_TIMEOUT' });
  await enqueue(`${job.orderId}:book:${job.attempt + 1}`, 'delivery.book', { brandId: job.brandId, orderId: job.orderId } satisfies P);
}

async function cancelWithPartner(job: JobRow, reason: string) {
  if (!job.partnerJobId) return;
  try {
    await deliveryProvider(job.partner)?.cancelJob(job.partnerJobId, reason);
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    logger.warn({ jobId: job.id, partner: job.partner, err: e.message }, 'partner cancel failed; job closed on our side');
  }
}

/** The order was cancelled: release the rider. */
export async function cancelForOrder(orderId: string, reason: string) {
  const job = await activeJob(orderId);
  if (!job) return;
  await cancelWithPartner(job, reason);
  await db().update(jobs).set({ status: 'cancelled', failureReason: reason, updatedAt: new Date() }).where(eq(jobs.id, job.id));
}

/** The latest job per order, with the rider's last position, for the console and tracking views. */
export async function deliveryFor(orderIds: string[]): Promise<Map<string, OrderDelivery>> {
  const latest = await db().selectDistinctOn([jobs.orderId]).from(jobs).where(inArray(jobs.orderId, orderIds)).orderBy(jobs.orderId, desc(jobs.attempt));
  const locs = latest.length
    ? await db().selectDistinctOn([riderLocations.jobId]).from(riderLocations).where(inArray(riderLocations.jobId, latest.map((j) => j.id))).orderBy(riderLocations.jobId, desc(riderLocations.at))
    : [];
  return new Map(latest.map((j) => {
    const l = locs.find((x) => x.jobId === j.id);
    return [j.orderId, {
      partner: j.partner, status: j.status, riderName: j.riderName, riderPhoneMasked: j.riderPhoneMasked, trackingUrl: j.trackingUrl,
      etaDropAt: j.etaDropAt?.toISOString() ?? null, location: l ? { lat: l.lat, lng: l.lng, at: l.at.toISOString() } : null,
    }];
  }));
}
setDeliveryLookup(deliveryFor);

/** The kitchen sends its own rider (LLD 4.4): any 3PL job is cancelled, and staff record pickup and delivery. */
export async function assignOwnRider(orderId: string, rider: OwnRiderRequest) {
  const o = await orderForDelivery(orderId);
  if (o?.type !== 'delivery' || !['ACCEPTED', 'RIDER_ASSIGNED', 'READY'].includes(o.status)) {
    throw new DomainError('INVALID_TRANSITION', 'An own rider can only take a delivery order before pickup');
  }
  await cancelForOrder(orderId, 'OWN_RIDER');
  const attempt = (await db().select({ id: jobs.id }).from(jobs).where(eq(jobs.orderId, orderId))).length + 1;
  const riderPhoneMasked = `${rider.riderPhone.slice(0, 3)}******${rider.riderPhone.slice(-4)}`;
  await db().insert(jobs).values({ id: uuidv7(), brandId: o.brandId, orderId, outletId: o.outletId, partner: 'own', attempt, status: 'assigned', riderName: rider.riderName, riderPhoneMasked });
  await applyDeliveryUpdate(orderId, 'assigned');
  await emit('delivery.update', orderId, { orderId, status: 'assigned', rider: { name: rider.riderName, phoneMasked: riderPhoneMasked }, location: null, etaDropAt: null, trackingUrl: null });
  return (await deliveryFor([orderId])).get(orderId)!;
}

defineHandler<P>('delivery.book', RETRIES.delivery, (p) => withBrand(p.brandId, () => book(p.orderId)));
defineHandler<JobP & { n: number }>('delivery.poll', RETRIES.delivery, (p) => withBrand(p.brandId, () => poll(p.jobId, p.n)));
defineHandler<JobP>('delivery.assign-timer', RETRIES.timers, (p) => withBrand(p.brandId, () => assignTimeout(p.jobId)));

subscribe('order.accepted', 'delivery.schedule-booking', async (e) => {
  await enqueue(`${e.aggregateId}:book:1`, 'delivery.book', { brandId: e.brandId!, orderId: e.aggregateId } satisfies P);
});
subscribe<{ reason: string | null }>('order.cancelled', 'delivery.cancel-job', (e) =>
  withBrand(e.brandId!, () => cancelForOrder(e.aggregateId, e.payload.reason ?? 'ORDER_CANCELLED')));

// Own-rider jobs follow the order, since no partner reports on them.
for (const [event, status] of [['order.picked_up', 'picked_up'], ['order.delivered', 'delivered']] as const) {
  subscribe(event, `delivery.own-${status}`, (e) => withBrand(e.brandId!, async () => {
    await db().update(jobs).set({ status, updatedAt: new Date() })
      .where(and(eq(jobs.orderId, e.aggregateId), eq(jobs.partner, 'own'), inArray(jobs.status, ACTIVE)));
  }));
}
