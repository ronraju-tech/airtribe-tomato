import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { transition } from '../src/modules/orders/orders.public.js';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let owner: string;
let token: string;
let item: string;
const http = () => request(app.getHttpServer());
const admin = (r: request.Test) => r.set('Authorization', `Bearer ${owner}`);
const as = (r: request.Test) => r.set('Host', s.a.host).set('Authorization', `Bearer ${token}`);
const settle = async () => { for (let i = 0; i < 3; i++) { await relayOutbox(); await runDueJobs(); } };
const rows = async (q: ReturnType<typeof sql>) => (await platformDb().execute(q)).rows;
const quote = (code: string) => as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: item, qty: 1 }], couponCode: code });
const place = (q: { quoteId: string; signature: string }) =>
  as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' });
const coupon = async (body: object) => (await admin(http().post('/v1/admin/coupons')).send({ kind: 'flat', value: 5000, ...body }).expect(201)).body as { id: string };
const stats = async (id: string) => (await admin(http().get(`/v1/admin/coupons/${id}/stats`)).expect(200)).body;

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  item = (await admin(http().post('/v1/admin/items')).send({ name: 'Thali', basePricePaise: 29900 }).expect(201)).body.id;
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
});
afterAll(() => stopApp(app));

describe('coupon admin', () => {
  it('creates, edits, pauses and archives a coupon', async () => {
    const c = (await admin(http().post('/v1/admin/coupons')).send({ code: 'save50', kind: 'flat', value: 5000, endsAt: '2027-01-31T18:30:00Z' }).expect(201)).body;
    expect(c).toMatchObject({ code: 'SAVE50', kind: 'flat', value: 5000, usedCount: 0, status: 'active', perCustomerLimit: 1, endsAt: '2027-01-31T18:30:00.000Z' });
    expect(c).not.toHaveProperty('brandId');
    await admin(http().post('/v1/admin/coupons')).send({ code: 'SAVE50', kind: 'flat', value: 1 }).expect(400);
    await admin(http().post('/v1/admin/coupons')).send({ code: 'BIG', kind: 'percent', value: 20000 }).expect(400);

    expect((await admin(http().patch(`/v1/admin/coupons/${c.id}`)).send({ status: 'paused', endsAt: null }).expect(200)).body).toMatchObject({ status: 'paused', endsAt: null });
    expect((await quote('SAVE50')).status).toBe(422); // paused
    await admin(http().delete(`/v1/admin/coupons/${c.id}`)).expect(204);
    expect((await admin(http().get('/v1/admin/coupons')).expect(200)).body.items).toEqual([]);
  });

  it('holds a use on order, releases it on reject, redeems it on collection and moves customer stats', async () => {
    const c = await coupon({ code: 'TWICE', totalLimit: 2, perCustomerLimit: 5 });
    const first = (await place((await quote('TWICE').expect(200)).body).expect(201)).body.orderId as string;
    const second = (await place((await quote('TWICE').expect(200)).body).expect(201)).body.orderId as string;
    expect((await rows(sql`select used_count from crm.coupons where id = ${c.id}`))[0]).toEqual({ used_count: 2 });
    expect((await quote('TWICE')).status).toBe(422); // used up while both are held

    await withBrand(s.a.id, () => transition(first, 'reject', { type: 'staff' }, { reason: 'KITCHEN_BUSY' }));
    for (const a of ['accept', 'markReady', 'collected'] as const) await withBrand(s.a.id, () => transition(second, a, { type: 'staff' }, { prepTimeMin: 10 }));
    await settle();
    expect(await stats(c.id)).toEqual({ held: 0, redeemed: 1, released: 1, discountPaise: 5000 });
    expect((await rows(sql`select used_count from crm.coupons where id = ${c.id}`))[0]).toEqual({ used_count: 1 });
    expect((await rows(sql`select order_count, lifetime_paise > 0 as spent, last_order_at is not null as dated from crm.customers where phone = '+919812345678' and brand_id = ${s.a.id}`))[0])
      .toEqual({ order_count: 1, spent: true, dated: true });
  });

  it('refuses the last use to a second order placed from an older quote', async () => {
    await coupon({ code: 'ONCE', totalLimit: 1, perCustomerLimit: 5 });
    const [q1, q2] = [(await quote('ONCE').expect(200)).body, (await quote('ONCE').expect(200)).body];
    await place(q1).expect(201);
    expect((await place(q2)).status).toBe(422);
  });
});
