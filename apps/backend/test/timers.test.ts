import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { transition } from '../src/modules/orders/orders.public.js';
import { sweepOverdueOrders } from '../src/modules/orders/timers.js';
import { type FakePayments, paymentProvider } from '../src/modules/payments/payments.public.js';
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
const order = async (paymentMethod: 'online' | 'cod') => {
  const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
  return (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod }).expect(201)).body;
};
/** Makes the named timer due now and runs the queue. */
const fire = async (jobId: string) => {
  await relayOutbox(); await runDueJobs();
  expect(await rows(sql`update platform.jobs set run_at = now() - interval '1 second' where id = ${jobId} returning id`)).toHaveLength(1);
  await runDueJobs(); await relayOutbox(); await runDueJobs();
};
const order$ = async (id: string) => (await rows(sql`select status, cancel_reason from orders.orders where id = ${id}`))[0];

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  item = (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Dal', basePricePaise: 19900 }).expect(201)).body.id;
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
});
afterAll(() => stopApp(app));

describe('order timers', () => {
  it('cancels an unpaid order when the payment timer fires', async () => {
    const o = await order('online');
    const [job] = await rows(sql`select run_at > now() + interval '14 minutes' as later from platform.jobs where id = ${`${o.orderId}:pay`}`);
    expect(job).toEqual({ later: true });
    await fire(`${o.orderId}:pay`);
    expect(await order$(o.orderId)).toEqual({ status: 'CANCELLED', cancel_reason: 'PAYMENT_TIMEOUT' });
  });

  it('places the order instead if the gateway says it was paid', async () => {
    const o = await order('online');
    (paymentProvider() as FakePayments).captured.set(o.payment.providerOrderId, { providerPaymentId: 'pay_late', amountPaise: o.payment.amountPaise });
    await fire(`${o.orderId}:pay`);
    expect((await order$(o.orderId))!.status).toBe('PLACED');
  });

  it('alerts at 90 s and auto-rejects an order nobody accepts', async () => {
    const o = await order('cod');
    await fire(`${o.orderId}:accept-alert`);
    expect(await rows(sql`select type from platform.outbox where aggregate_id = ${o.orderId} and type = 'order.accept_alert'`)).toHaveLength(1);
    expect((await order$(o.orderId))!.status).toBe('PLACED');
    await fire(`${o.orderId}:accept`);
    expect(await order$(o.orderId)).toEqual({ status: 'REJECTED', cancel_reason: 'NOT_ACCEPTED' });
  });

  it('does nothing once the order has moved on', async () => {
    const o = await order('cod');
    await relayOutbox(); await runDueJobs();
    await withBrand(s.a.id, () => transition(o.orderId, 'accept', { type: 'staff' }));
    await fire(`${o.orderId}:accept`);
    expect((await order$(o.orderId))!.status).toBe('ACCEPTED');
  });

  it('sweeps overdue orders whose timer job went dead', async () => {
    const o = await order('online');
    await platformDb().execute(sql`update platform.jobs set dead_at = now() where id = ${`${o.orderId}:pay`}`);
    await platformDb().execute(sql`update orders.orders set created_at = now() - interval '20 minutes' where id = ${o.orderId}`);
    expect(await sweepOverdueOrders()).toBe(1);
    expect((await order$(o.orderId))!.status).toBe('CANCELLED');
    expect(await sweepOverdueOrders()).toBe(0);
  });
});
