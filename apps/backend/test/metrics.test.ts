import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platformDb } from '../src/modules/platform/db.js';
import { redis } from '../src/modules/platform/redis.js';
import { CIRCUITS_KEY } from '../src/modules/platform/vendor-http.js';
import { CONSOLE_SEEN_KEY } from '../src/modules/realtime/realtime.js';
import type { Seed } from '../src/seed.js';
import { resetData, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
const exec = (q: ReturnType<typeof sql>) => platformDb().execute(q);
const scrape = () => request(app.getHttpServer()).get('/v1/metrics').set('Authorization', `Bearer ${process.env.METRICS_TOKEN}`);
const value = (text: string, series: string) => {
  const l = text.split('\n').find((x) => x.startsWith(`${series} `));
  return l === undefined ? undefined : Number(l.slice(series.length + 1));
};

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  await redis().del(CIRCUITS_KEY, CONSOLE_SEEN_KEY);
});
afterAll(() => stopApp(app));

describe('metrics', () => {
  it('needs the scrape token', async () => {
    await request(app.getHttpServer()).get('/v1/metrics').expect(404);
    await request(app.getHttpServer()).get('/v1/metrics').set('Authorization', 'Bearer wrong').expect(404);
  });

  it('reports the alert inputs from Postgres and Redis', async () => {
    const at = new Date(Date.now() - 20 * 60_000).toISOString();
    const orderId = uuidv7();
    await exec(sql`insert into orders.orders (id, brand_id, outlet_id, customer_id, number, type, status, payment_method, subtotal_paise, tax_paise, total_paise, quote_id, idempotency_key, created_at)
      values (${orderId}, ${s.b.id}, ${s.b.outletId}, ${uuidv7()}, 'BB-1', 'takeaway', 'PLACED', 'online', 1000, 0, 1000, ${uuidv4()}, ${uuidv4()}, ${at})`);
    for (const status of ['captured', 'failed', 'failed']) {
      await exec(sql`insert into payments.payments (id, brand_id, order_id, amount_paise, status) values (${uuidv7()}, ${s.b.id}, ${orderId}, 1000, ${status})`);
    }
    await exec(sql`insert into platform.outbox (type, aggregate_id, brand_id, payload, created_at) values ('test.event', ${orderId}, ${s.b.id}, '{}', now() - interval '45 seconds')`);
    await redis().hset(CIRCUITS_KEY, 'shadowfax', String(Date.now() + 60_000), 'porter', String(Date.now() - 1));

    const text = (await scrape().expect(200).expect('content-type', /text\/plain/)).text;
    expect(value(text, 'airtribe_orders_placed_total')).toBe(1);
    expect(value(text, 'airtribe_orders_stuck')).toBe(1); // PLACED for 20 min
    expect(value(text, 'airtribe_payment_success_ratio_10m')).toBeCloseTo(1 / 3);
    expect(value(text, 'airtribe_outbox_lag_seconds')).toBeGreaterThanOrEqual(45);
    expect(value(text, 'airtribe_circuit_open{vendor="shadowfax"}')).toBe(1);
    expect(text).not.toContain('vendor="porter"');
  });

  it('flags open outlets with no console for 5 minutes', async () => {
    const { rows } = await exec(sql`select id from outlets.outlets where archived_at is null`);
    await exec(sql`update outlets.outlets set status = 'open', paused_until = null`);
    await exec(sql`delete from outlets.outlet_hours`);
    await exec(sql`insert into outlets.outlet_hours (outlet_id, brand_id, weekday, opens, closes) select o.id, o.brand_id, d, '00:00', '23:59' from outlets.outlets o, generate_series(0, 6) d`);
    await redis().zadd(CONSOLE_SEEN_KEY, Date.now(), s.a.outletId);
    const text = (await scrape().expect(200)).text;
    expect(value(text, 'airtribe_outlets_console_offline')).toBe(rows.length - 1);
    expect(text).not.toContain(`outlet_id="${s.a.outletId}"`);
    expect(text).toContain(`outlet_id="${s.b.outletId}"`);
  });
});
