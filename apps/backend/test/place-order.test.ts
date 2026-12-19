import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakePayments, setPaymentProvider } from '../src/modules/payments/payments.public.js';
import { ProviderError } from '../src/modules/platform/errors.js';
import { platformDb } from '../src/modules/platform/db.js';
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
