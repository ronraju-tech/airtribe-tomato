import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toCsv } from '../src/modules/analytics/reports.js';
import { platformDb } from '../src/modules/platform/db.js';
import type { Seed } from '../src/seed.js';
import { resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let owner: string;
const http = () => request(app.getHttpServer());
const exec = (q: ReturnType<typeof sql>) => platformDb().execute(q);
const report = (name: string, query: string, token = owner) => http().get(`/v1/admin/reports/${name}?from=2026-12-07&to=2026-12-13${query}`).set('Authorization', `Bearer ${token}`);
let n = 0;

/** Writes an order row directly, at a fixed time, so the expected totals are plain arithmetic. */
async function order(o: { at: string; status: string; customer: string; total: number; cod?: boolean; reason?: string; item?: string }) {
  const id = uuidv7();
  await exec(sql`insert into orders.orders (id, brand_id, outlet_id, customer_id, number, type, status, payment_method, subtotal_paise, discount_paise, tax_paise, total_paise, quote_id, idempotency_key, cancel_reason, created_at)
    values (${id}, ${s.a.id}, ${s.a.outletId}, ${o.customer}, ${`MZ-${++n}`}, 'takeaway', ${o.status}, ${o.cod ? 'cod' : 'online'}, ${o.total}, 0, 0, ${o.total}, ${uuidv4()}, ${uuidv4()}, ${o.reason ?? null}, ${o.at})`);
  await exec(sql`insert into orders.order_items (id, brand_id, order_id, item_id, name, unit_price_paise, qty, tax_rate_bp, line_total_paise)
    values (${uuidv7()}, ${s.a.id}, ${id}, ${o.item ?? '00000000-0000-7000-8000-000000000001'}, 'Thali', ${o.total}, 1, 500, ${o.total})`);
  return id;
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
});
afterAll(() => stopApp(app));

describe('reports for a test week', () => {
  it('match the orders: IST days, completed sales, cancellations, hours, items and repeat customers', async () => {
    const c1 = uuidv7();
    const c2 = uuidv7();
    await order({ at: '2026-11-20T08:00:00Z', status: 'COMPLETED', customer: c1, total: 10000 }); // before the week: makes c1 a repeat customer
    await order({ at: '2026-12-07T19:00:00Z', status: 'DELIVERED', customer: c1, total: 20000, cod: true }); // 00:30 IST on Dec 8
    await order({ at: '2026-12-08T06:30:00Z', status: 'COMPLETED', customer: c2, total: 30000 }); // noon IST Dec 8
    await order({ at: '2026-12-08T07:00:00Z', status: 'REJECTED', customer: c2, total: 5000 });
    await order({ at: '2026-12-08T07:10:00Z', status: 'CANCELLED', customer: c2, total: 5000, reason: 'PAYMENT_TIMEOUT' }); // never placed
    await order({ at: '2026-12-06T18:29:00Z', status: 'COMPLETED', customer: c2, total: 99900 }); // 23:59 IST Dec 6: outside
    await order({ at: '2026-12-13T18:29:00Z', status: 'COMPLETED', customer: c2, total: 7000 }); // 23:59 IST Dec 13: inside

    const sales = (await report('sales', '').expect(200)).body.items;
    expect(sales).toEqual([
      { day: '2026-12-08', outletId: s.a.outletId, orders: 3, completed: 2, cancelled: 1, codOrders: 1, grossPaise: 50000, discountPaise: 0, netPaise: 50000, aovPaise: 25000 },
      { day: '2026-12-13', outletId: s.a.outletId, orders: 1, completed: 1, cancelled: 0, codOrders: 0, grossPaise: 7000, discountPaise: 0, netPaise: 7000, aovPaise: 7000 },
    ]);
    expect((await report('hourly', '').expect(200)).body.items).toEqual([
      { day: '2026-12-08', hour: 0, orders: 1, netPaise: 20000 },
      { day: '2026-12-08', hour: 12, orders: 2, netPaise: 30000 },
      { day: '2026-12-13', hour: 23, orders: 1, netPaise: 7000 },
    ]);
    expect((await report('items', '').expect(200)).body.items).toEqual([{ itemId: '00000000-0000-7000-8000-000000000001', name: 'Thali', qty: 3, netPaise: 57000 }]);
    // c1 first ordered in November (repeat); c2's first completed order is Dec 6, inside December (new).
    expect((await report('repeat', '').expect(200)).body.items).toEqual([{ month: '2026-12', newCustomers: 1, repeatCustomers: 1, repeatRateBp: 5000 }]);
    expect((await report('coupons', '').expect(200)).body.items).toEqual([]);
    expect((await report('delivery', '').expect(200)).body.items).toEqual([]);

    const otherBrand = (await staffToken(app, s.b.ownerEmail)).accessToken;
    expect((await report('sales', '', otherBrand).expect(200)).body.items).toEqual([]);

    const csv = await report('sales', '&format=csv').expect(200);
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.text.split('\r\n')[0]).toBe('day,outletId,orders,completed,cancelled,codOrders,grossPaise,discountPaise,netPaise,aovPaise');
    expect(csv.text.split('\r\n')[1]).toBe(`2026-12-08,${s.a.outletId},3,2,1,1,50000,0,50000,25000`);
  });

  it('validates the range', async () => {
    await http().get('/v1/admin/reports/sales?from=2026-12-13&to=2026-12-07').set('Authorization', `Bearer ${owner}`).expect(400);
    await http().get('/v1/admin/reports/sales?from=2025-01-01&to=2026-12-07').set('Authorization', `Bearer ${owner}`).expect(400);
  });

  it('limits outlet managers to their own outlet and refuses outlet staff', async () => {
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    await report('sales', `&outletId=${s.a.outletId}`, staff).expect(403);
    await exec(sql`update identity.staff_roles set role = 'outlet_manager' where staff_id = ${s.a.staffId}`);
    const manager = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    await report('sales', `&outletId=${s.a.outletId}`, manager).expect(200);
    await report('sales', '', manager).expect(403);
  });
});

describe('csv', () => {
  it('quotes separators and defuses formulas', () => {
    expect(toCsv(['a', 'b'], [{ a: 'x,"y"', b: '=HYPERLINK()' }, { a: -5, b: null }])).toBe('a,b\r\n"x,""y""",\'=HYPERLINK()\r\n-5,\r\n');
  });
});
