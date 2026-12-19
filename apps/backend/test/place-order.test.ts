import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { transition } from '../src/modules/orders/orders.public.js';
import { FakePayments, paymentProvider, setPaymentProvider } from '../src/modules/payments/payments.public.js';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import { ProviderError } from '../src/modules/platform/errors.js';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let token: string;
let item: string;
let addressId: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set('Host', s.a.host).set('Authorization', `Bearer ${token}`);
const quote = async (extra: object = {}) =>
  (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'delivery', addressId, items: [{ itemId: item, qty: 2 }], ...extra }).expect(200)).body;
const place = (q: { quoteId: string; signature: string }, paymentMethod = 'online', key = uuidv4()) =>
  as(http().post('/v1/store/orders')).set('Idempotency-Key', key).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod });
const rows = async (q: ReturnType<typeof sql>) => (await platformDb().execute(q)).rows;

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  item = (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Paneer Bowl', basePricePaise: 24900 }).expect(201)).body.id;
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
  addressId = (await as(http().post('/v1/store/me/addresses')).send({ line1: '12 MG Road', location: { lat: s.a.location.lat + 0.01, lng: s.a.location.lng } }).expect(201)).body.id;
});
afterEach(() => setPaymentProvider(undefined));
afterAll(() => stopApp(app));

describe('place order', () => {
  it('opens a gateway order for online payment and replays on the same key', async () => {
    const q = await quote();
    const key = uuidv4();
    const res = await place(q, 'online', key).expect(201);
    expect(res.body).toMatchObject({ status: 'PENDING_PAYMENT', number: expect.stringMatching(/^[A-Z]+-\d+$/), payment: { provider: 'fake', amountPaise: q.totalPaise, providerOrderId: expect.stringMatching(/^order_fake_/) } });
    const again = await place(q, 'online', key).expect(201);
    expect(again.body).toEqual(res.body);
    expect((await place({ ...q, signature: 'other' }, 'online', key)).body.error.code).toBe('IDEMPOTENCY_MISMATCH');
    expect((await place(q)).body.error.code).toBe('QUOTE_EXPIRED'); // spent

    const [o] = await rows(sql`select status, total_paise, address_snapshot->>'line1' as line1 from orders.orders where id = ${res.body.orderId}`);
    expect(o).toMatchObject({ status: 'PENDING_PAYMENT', total_paise: String(q.totalPaise), line1: '12 MG Road' });
    expect(await rows(sql`select qty, name from orders.order_items where order_id = ${res.body.orderId}`)).toEqual([{ qty: 2, name: 'Paneer Bowl' }]);
    expect(await rows(sql`select status, provider from payments.payments where order_id = ${res.body.orderId}`)).toEqual([{ status: 'created', provider: 'fake' }]);

    const got = (await as(http().get(`/v1/store/orders/${res.body.orderId}`)).expect(200)).body;
    expect(got).toMatchObject({ number: res.body.number, status: 'PENDING_PAYMENT', totalPaise: q.totalPaise, address: { line1: '12 MG Road' }, lines: [{ name: 'Paneer Bowl', qty: 2 }], timeline: [{ status: 'PENDING_PAYMENT' }] });
    token = (await customerToken(app, s.a.host, '+919800000001')).accessToken;
    expect((await as(http().get(`/v1/store/orders/${res.body.orderId}`))).status).toBe(404);
  });

  it('places COD orders straight away with consecutive numbers and holds the coupon', async () => {
    await platformDb().execute(sql`insert into crm.coupons (id, brand_id, code, kind, value) values (${uuidv7()}, ${s.a.id}, 'FLAT50', 'flat', 5000)`);
    const a = (await place(await quote({ couponCode: 'FLAT50' }), 'cod').expect(201)).body;
    const b = (await place(await quote(), 'cod').expect(201)).body;
    expect(a).toMatchObject({ status: 'PLACED', payment: null });
    expect(Number(b.number.split('-')[1])).toBe(Number(a.number.split('-')[1]) + 1);
    expect(await rows(sql`select type from platform.outbox where aggregate_id = ${a.orderId}`)).toEqual([{ type: 'order.placed' }]);
    expect(await rows(sql`select status, discount_paise from crm.redemptions where order_id = ${a.orderId}`)).toEqual([{ status: 'held', discount_paise: '5000' }]);
    expect(await rows(sql`select from_status, to_status, actor_type from orders.order_events where order_id = ${a.orderId}`)).toEqual([{ from_status: null, to_status: 'PLACED', actor_type: 'customer' }]);
  });

  it('re-checks stock and refuses a quote that is not this customer\'s', async () => {
    const q = await quote();
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    await http().patch(`/v1/outlet/${s.a.outletId}/stock`).set('Authorization', `Bearer ${staff}`).send({ items: [{ itemId: item, outOfStockUntil: new Date(Date.now() + 3_600_000).toISOString() }] }).expect(200);
    expect((await place(q)).body.error.code).toBe('ITEM_OUT_OF_STOCK');
    // The failed attempt rolled back, so the quote is still unspent for its owner but never usable by someone else.
    token = (await customerToken(app, s.a.host, '+919800000001')).accessToken;
    expect((await place(q)).body.error.code).toBe('QUOTE_CHANGED');
  });

  it('rolls everything back when the gateway is down', async () => {
    const fake = new FakePayments('x'.repeat(32));
    fake.createOrder = async () => { throw new ProviderError('razorpay', true, 'down'); };
    setPaymentProvider(fake);
    const q = await quote();
    expect((await place(q)).status).toBe(503);
    expect(await rows(sql`select id from orders.orders`)).toEqual([]);
    setPaymentProvider(undefined);
    expect((await place(q)).status).toBe(201);
  });

  it('needs a saved address for delivery and an Idempotency-Key', async () => {
    const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'delivery', deliverTo: s.a.location, items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
    expect((await place(q)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await as(http().post('/v1/store/orders')).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' })).status).toBe(400);
  });
});

describe('payment capture', () => {
  const fake = () => paymentProvider() as FakePayments;
  const drain = async () => { await relayOutbox(); await runDueJobs(); };
  const hook = (body: object, eventId = uuidv4()) => {
    const raw = JSON.stringify(body);
    return http().post('/v1/hooks/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Event-Id', eventId).set('X-Razorpay-Signature', fake().sign(raw)).send(raw);
  };
  const captured = (providerOrderId: string, amount: number) => ({ event: 'payment.captured', payload: { payment: { entity: { id: `pay_${uuidv4().slice(0, 8)}`, order_id: providerOrderId, amount, method: 'upi', status: 'captured' } } } });
  const status = async (id: string) => (await rows(sql`select status from orders.orders where id = ${id}`))[0]!.status;

  it('places the order on a verified checkout callback, once', async () => {
    const o = (await place(await quote()).expect(201)).body;
    const body = { razorpayOrderId: o.payment.providerOrderId, razorpayPaymentId: 'pay_1', signature: fake().sign(`${o.payment.providerOrderId}|pay_1`) };
    expect((await as(http().post(`/v1/store/orders/${o.orderId}/payment/verify`)).send({ ...body, signature: 'bad' })).body.error.code).toBe('VALIDATION_FAILED');
    expect((await as(http().post(`/v1/store/orders/${o.orderId}/payment/verify`)).send(body).expect(200)).body).toEqual({ orderId: o.orderId, status: 'PLACED' });
    await as(http().post(`/v1/store/orders/${o.orderId}/payment/verify`)).send(body).expect(200);
    expect(await rows(sql`select type from platform.outbox where aggregate_id = ${o.orderId} order by id`)).toEqual([{ type: 'payment.captured' }, { type: 'order.placed' }]);
  });

  it('takes the webhook once, rejects bad signatures and places the order in the worker', async () => {
    const o = (await place(await quote()).expect(201)).body;
    expect((await http().post('/v1/hooks/razorpay').set('X-Razorpay-Signature', 'nope').send({ event: 'x' })).status).toBe(401);
    const ev = captured(o.payment.providerOrderId, o.payment.amountPaise);
    await hook(ev, 'evt_1').expect(200);
    await hook(ev, 'evt_1').expect(200);
    expect(await status(o.orderId)).toBe('PENDING_PAYMENT');
    await drain();
    expect(await status(o.orderId)).toBe('PLACED');
    expect(await rows(sql`select status, method from payments.payments where order_id = ${o.orderId}`)).toEqual([{ status: 'captured', method: 'upi' }]);
    expect(await rows(sql`select processed_at is not null as done from platform.webhook_inbox where event_id = 'evt_1'`)).toEqual([{ done: true }]);
  });

  it('does not place on a short payment and asks for a refund on a cancelled order', async () => {
    const short = (await place(await quote()).expect(201)).body;
    await hook(captured(short.payment.providerOrderId, 100)).expect(200);
    const late = (await place(await quote()).expect(201)).body;
    await withBrand(s.a.id, () => transition(late.orderId, 'customerCancel', { type: 'customer' }));
    await hook(captured(late.payment.providerOrderId, late.payment.amountPaise)).expect(200);
    await drain();
    expect(await status(short.orderId)).toBe('PENDING_PAYMENT');
    expect(await rows(sql`select type from platform.outbox where aggregate_id = ${short.orderId} and type = 'payment.mismatch'`)).toHaveLength(1);
    expect(await status(late.orderId)).toBe('CANCELLED');
    expect(await rows(sql`select type from platform.outbox where aggregate_id = ${late.orderId} and type = 'payment.refund_needed'`)).toHaveLength(1);
  });
});
