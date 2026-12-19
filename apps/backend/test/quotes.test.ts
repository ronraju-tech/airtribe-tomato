import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import { verifyQuote } from '../src/modules/pricing/pricing.public.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let item: string;
const http = () => request(app.getHttpServer());
const near = () => ({ lat: s.a.location.lat + 0.01, lng: s.a.location.lng + 0.01 });
const quote = (body: object, token?: string) => {
  const r = http().post('/v1/store/quotes').set('Host', s.a.host);
  if (token) r.set('Authorization', `Bearer ${token}`);
  return r.send({ outletId: s.a.outletId, ...body });
};

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  const res = await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Paneer Bowl', basePricePaise: 24900, packagingPaise: 1000 }).expect(201);
  item = res.body.id;
});
afterAll(() => stopApp(app));

describe('quotes', () => {
  it('prices a delivery cart with the zone fee and signs it', async () => {
    const res = await quote({ type: 'delivery', deliverTo: near(), items: [{ itemId: item, qty: 2 }] }).expect(200);
    const q = res.body;
    expect(q).toMatchObject({ subtotalPaise: 49800, packagingPaise: 2000, discountPaise: 0 });
    expect(q.deliveryFeePaise).toBeGreaterThanOrEqual(3000); // seed zone: ₹30 base + ₹8/km past 2 km
    expect(q.taxPaise).toBe(2490 + 100);
    expect(q.totalPaise).toBe(49800 + 2000 + q.deliveryFeePaise + q.taxPaise);
    expect(q.etaMin).toBeGreaterThan(20);
    const row = await withBrand(s.a.id, () => verifyQuote(q.quoteId, q.signature));
    expect(row.totalPaise).toBe(q.totalPaise);
    await expect(withBrand(s.a.id, () => verifyQuote(q.quoteId, q.signature.replace(/.$/, (c: string) => (c === 'A' ? 'B' : 'A'))))).rejects.toMatchObject({ code: 'QUOTE_CHANGED' });
  });

  it('takeaway has no fee and needs the outlet open', async () => {
    const q = (await quote({ type: 'takeaway', items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
    expect(q.deliveryFeePaise).toBe(0);
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    await http().put(`/v1/outlet/${s.a.outletId}/status`).set('Authorization', `Bearer ${staff}`).send({ status: 'closed' }).expect(200);
    expect((await quote({ type: 'takeaway', items: [{ itemId: item, qty: 1 }] })).body.error.code).toBe('OUTLET_CLOSED');
  });

  it('refuses delivery outside the zone and out-of-stock items', async () => {
    expect((await quote({ type: 'delivery', deliverTo: { lat: 28.6, lng: 77.2 }, items: [{ itemId: item, qty: 1 }] })).body.error.code).toBe('NOT_SERVICEABLE');
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    await http().patch(`/v1/outlet/${s.a.outletId}/stock`).set('Authorization', `Bearer ${staff}`).send({ items: [{ itemId: item, outOfStockUntil: new Date(Date.now() + 3_600_000).toISOString() }] }).expect(200);
    expect((await quote({ type: 'takeaway', items: [{ itemId: item, qty: 1 }] })).body.error.code).toBe('ITEM_OUT_OF_STOCK');
  });

  it('applies a coupon for a signed-in customer only', async () => {
    await platformDb().execute(sql`insert into crm.coupons (id, brand_id, code, kind, value, max_discount_paise) values (${uuidv7()}, ${s.a.id}, 'WELCOME10', 'percent', 1000, 3000)`);
    const body = { type: 'takeaway', items: [{ itemId: item, qty: 2 }], couponCode: 'welcome10' };
    expect((await quote(body)).body.error.code).toBe('COUPON_INVALID');
    const c = await customerToken(app, s.a.host, '+919812345678');
    const q = (await quote(body, c.accessToken).expect(200)).body;
    expect(q).toMatchObject({ discountPaise: 3000, couponCode: 'WELCOME10' });
    expect((await quote({ ...body, couponCode: 'NOPE' }, c.accessToken)).body.error.code).toBe('COUPON_INVALID');
  });
});
