import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platformDb } from '../src/modules/platform/db.js';
import type { Seed } from '../src/seed.js';
import { resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let admin: string;
const http = () => request(app.getHttpServer());
const as = (t: string) => (r: request.Test) => r.set('Authorization', `Bearer ${t}`);
const exec = (q: ReturnType<typeof sql>) => platformDb().execute(q);

async function order(status: string, minutesAgo: number, type = 'takeaway') {
  const id = uuidv7();
  const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  await exec(sql`insert into orders.orders (id, brand_id, outlet_id, customer_id, number, type, status, payment_method, subtotal_paise, tax_paise, total_paise, quote_id, idempotency_key, created_at)
    values (${id}, ${s.b.id}, ${s.b.outletId}, ${uuidv7()}, ${`BB-${id.slice(-6)}`}, ${type}, ${status}, 'cod', 1000, 0, 1000, ${uuidv4()}, ${uuidv4()}, ${at})`);
  await exec(sql`insert into orders.order_events (brand_id, order_id, to_status, actor_type, at) values (${s.b.id}, ${id}, ${status}, 'system', ${at})`);
  return id;
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  admin = (await staffToken(app, s.adminEmail)).accessToken;
});
afterAll(() => stopApp(app));

describe('stuck orders and force status', () => {
  it('lists orders past their expected time and lets support end one, audited', async () => {
    const stuck = await order('PLACED', 10);
    await order('PLACED', 1); // still within the accept window
    await order('ACCEPTED', 30); // still cooking
    const list = (await as(admin)(http().get('/v1/platform/stuck-orders')).expect(200)).body.items;
    expect(list).toEqual([expect.objectContaining({ id: stuck, brandName: 'Burger Barn', status: 'PLACED', minutes: 10 })]);

    await as(admin)(http().post(`/v1/platform/orders/${stuck}/force-status`)).send({ status: 'DELIVERED', reason: 'kitchen phoned' }).expect(409); // takeaway
    await as(admin)(http().post(`/v1/platform/orders/${stuck}/force-status`)).send({ status: 'CANCELLED', reason: 'no' }).expect(400); // reason too short
    expect((await as(admin)(http().post(`/v1/platform/orders/${stuck}/force-status`)).send({ status: 'CANCELLED', reason: 'kitchen closed early' }).expect(200)).body).toEqual({ status: 'CANCELLED' });
    await as(admin)(http().post(`/v1/platform/orders/${stuck}/force-status`)).send({ status: 'CANCELLED', reason: 'kitchen closed early' }).expect(409);

    const { rows: [o] } = await exec(sql`select status, cancel_reason from orders.orders where id = ${stuck}`);
    expect(o).toEqual({ status: 'CANCELLED', cancel_reason: 'kitchen closed early' });
    const { rows: [a] } = await exec(sql`select action, brand_id, before, after from audit.audit_log where target_id = ${stuck}`);
    expect(a).toMatchObject({ action: 'order.force_status', brand_id: s.b.id, before: { status: 'PLACED' }, after: { status: 'CANCELLED' } });
    const { rows: ev } = await exec(sql`select type from platform.outbox where aggregate_id = ${stuck}`);
    expect(ev).toEqual([{ type: 'order.cancelled' }]);
  });

  it('is for platform staff only', async () => {
    const owner = (await staffToken(app, s.b.ownerEmail)).accessToken;
    await as(owner)(http().get('/v1/platform/stuck-orders')).expect(403);
  });
});

describe('impersonation', () => {
  it('gives a 30 minute brand manager token for one brand, audited', async () => {
    await as(admin)(http().post('/v1/platform/impersonate')).send({ brandId: s.b.id, reason: 'x' }).expect(400);
    const t = (await as(admin)(http().post('/v1/platform/impersonate')).send({ brandId: s.b.id, reason: 'menu fix for the owner' }).expect(200)).body;
    expect(Date.parse(t.expiresAt) - Date.now()).toBeGreaterThan(29 * 60_000);
    await as(t.accessToken)(http().get('/v1/admin/coupons')).expect(200);
    await as(t.accessToken)(http().get('/v1/admin/staff')).expect(403); // managers do not manage staff
    const { rows } = await exec(sql`select action from audit.audit_log where target_id = ${s.b.id}`);
    expect(rows).toContainEqual({ action: 'brand.impersonate' });
  });
});

describe('dead jobs', () => {
  it('lists and replays a dead job once', async () => {
    await exec(sql`insert into platform.jobs (id, handler, payload, max_attempts, attempts, last_error, dead_at) values ('x:dead', 'orders.pay-timer', '{}', 3, 3, 'boom', now())`);
    expect((await as(admin)(http().get('/v1/platform/dead-jobs')).expect(200)).body.items).toEqual([expect.objectContaining({ id: 'x:dead', attempts: 3, lastError: 'boom' })]);
    await as(admin)(http().post('/v1/platform/dead-jobs/x%3Adead/replay')).expect(204);
    await as(admin)(http().post('/v1/platform/dead-jobs/x%3Adead/replay')).expect(404);
    const { rows: [j] } = await exec(sql`select dead_at, attempts from platform.jobs where id = 'x:dead'`);
    expect(j).toEqual({ dead_at: null, attempts: 0 });
  });
});
