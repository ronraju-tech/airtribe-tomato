import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { transition } from '../src/modules/orders/orders.public.js';
import { type FakePayments, paymentProvider, requestRefund } from '../src/modules/payments/payments.public.js';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let token: string;
let item: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set('Host', s.a.host).set('Authorization', `Bearer ${token}`);
const rows = async (q: ReturnType<typeof sql>) => (await platformDb().execute(q)).rows;
const drain = async () => { for (let i = 0; i < 3; i++) { await relayOutbox(); await runDueJobs(); } };
const fake = () => paymentProvider() as FakePayments;

/** An online order paid through the checkout callback, so it is PLACED with a captured payment. */
async function paidOrder(couponCode?: string) {
  const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: item, qty: 1 }], couponCode }).expect(200)).body;
  const o = (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'online' }).expect(201)).body;
  const pid = `pay_${uuidv4().slice(0, 8)}`;
  await as(http().post(`/v1/store/orders/${o.orderId}/payment/verify`)).send({ razorpayOrderId: o.payment.providerOrderId, razorpayPaymentId: pid, signature: fake().sign(`${o.payment.providerOrderId}|${pid}`) }).expect(200);
  return { ...o, providerPaymentId: pid };
}
const hook = (body: object) => {
  const raw = JSON.stringify(body);
  return http().post('/v1/hooks/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Event-Id', uuidv4()).set('X-Razorpay-Signature', fake().sign(raw)).send(raw).expect(200);
};
const refundsOf = (orderId: string) => rows(sql`select amount_paise::int as amount, status, provider_refund_id is not null as sent from payments.refunds where order_id = ${orderId}`);

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  item = (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Dal', basePricePaise: 19900 }).expect(201)).body.id;
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
});
afterAll(() => stopApp(app));

describe('refunds', () => {
  it('refunds a rejected paid order in full, releases the coupon, and settles on the webhook', async () => {
    await platformDb().execute(sql`insert into crm.coupons (id, brand_id, code, kind, value) values (${uuidv7()}, ${s.a.id}, 'FLAT20', 'flat', 2000)`);
    const o = await paidOrder('FLAT20');
    await withBrand(s.a.id, () => transition(o.orderId, 'reject', { type: 'staff' }, { reason: 'Kitchen closed' }));
    await drain();
    expect(await refundsOf(o.orderId)).toEqual([{ amount: o.payment.amountPaise, status: 'requested', sent: true }]);
    expect(fake().refunds.at(-1)).toMatchObject({ providerPaymentId: o.providerPaymentId, amountPaise: o.payment.amountPaise, receipt: `${o.orderId}:auto` });
    expect(await rows(sql`select status from crm.redemptions where order_id = ${o.orderId}`)).toEqual([{ status: 'released' }]);

    const [{ id }] = (await rows(sql`select provider_refund_id as id from payments.refunds where order_id = ${o.orderId}`)) as [{ id: string }];
    await hook({ event: 'refund.processed', payload: { refund: { entity: { id } } } });
    await drain();
    expect((await refundsOf(o.orderId))[0]).toMatchObject({ status: 'processed' });
    expect(await rows(sql`select type from platform.outbox where aggregate_id = ${o.orderId} and type = 'refund.processed'`)).toHaveLength(1);
  });

  it('guards against refunding more than was captured and repeats by key', async () => {
    const o = await paidOrder();
    const ask = (amountPaise: number, key: string) => withBrand(s.a.id, () => requestRefund({ orderId: o.orderId, amountPaise, reason: 'goodwill', actor: { type: 'staff', id: 'x' }, idempotencyKey: key }));
    const a = await ask(5000, 'k1');
    expect((await ask(5000, 'k1'))!.id).toBe(a!.id);
    await expect(ask(o.payment.amountPaise, 'k2')).rejects.toMatchObject({ code: 'REFUND_EXCEEDS_CAPTURED' });
    await ask(o.payment.amountPaise - 5000, 'k3');
    await expect(ask(1, 'k4')).rejects.toMatchObject({ code: 'REFUND_EXCEEDS_CAPTURED' });
  });

  it('frees the amount again when a refund fails', async () => {
    const o = await paidOrder();
    await withBrand(s.a.id, () => transition(o.orderId, 'customerCancel', { type: 'customer' }));
    await drain();
    const [{ id }] = (await rows(sql`select provider_refund_id as id from payments.refunds where order_id = ${o.orderId}`)) as [{ id: string }];
    await hook({ event: 'refund.failed', payload: { refund: { entity: { id } } } });
    await drain();
    expect((await refundsOf(o.orderId))[0]).toMatchObject({ status: 'failed' });
    const again = await withBrand(s.a.id, () => requestRefund({ orderId: o.orderId, reason: 'retry', actor: { type: 'staff' }, idempotencyKey: 'retry-1' }));
    expect(again!.amountPaise).toBe(o.payment.amountPaise);
  });

  it('does nothing for an order that was never paid online', async () => {
    const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
    const o = (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body;
    await withBrand(s.a.id, () => transition(o.orderId, 'customerCancel', { type: 'customer' }));
    await drain();
    expect(await refundsOf(o.orderId)).toEqual([]);
  });
});
