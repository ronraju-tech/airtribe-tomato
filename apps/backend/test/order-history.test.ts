import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { push } from '../src/modules/notifications/notifications.public.js';
import { transition } from '../src/modules/orders/orders.public.js';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let owner: string;
let token: string;
let thali: string;
let lassi: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set('Host', s.a.host).set('Authorization', `Bearer ${token}`);
const settle = async () => { for (let i = 0; i < 3; i++) { await relayOutbox(); await runDueJobs(); } };

/** A cash takeaway order, optionally taken through to collected. */
async function order(collected = false) {
  const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: thali, qty: 2 }, { itemId: lassi, qty: 1 }] }).expect(200)).body;
  const id = (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body.orderId as string;
  if (collected) for (const a of ['accept', 'markReady', 'collected'] as const) await withBrand(s.a.id, () => transition(id, a, { type: 'staff' }, { prepTimeMin: 10 }));
  return id;
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  const item = async (name: string) => (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name, basePricePaise: 19900 }).expect(201)).body.id as string;
  [thali, lassi] = [await item('Thali'), await item('Lassi')];
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
});
afterAll(() => stopApp(app));

describe('order history, reorder and ratings', () => {
  it('pages through past orders newest first', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 22; i++) ids.push(await order());
    const first = (await as(http().get('/v1/store/me/orders')).expect(200)).body;
    expect(first.items).toHaveLength(20);
    expect(first.items[0]).toMatchObject({ id: ids[21], itemsSummary: '2 x Thali, 1 x Lassi', rating: null });
    const second = (await as(http().get(`/v1/store/me/orders?cursor=${first.nextCursor}`)).expect(200)).body;
    expect(second.items.map((o: { id: string }) => o.id)).toEqual([ids[1], ids[0]]);
    expect(second.nextCursor).toBeNull();
  });

  it('rebuilds the cart and drops what is out of stock', async () => {
    const id = await order();
    await http().patch(`/v1/outlet/${s.a.outletId}/stock`).set('Authorization', `Bearer ${owner}`).send({ items: [{ itemId: lassi, outOfStockUntil: new Date(Date.now() + 3_600_000).toISOString() }] }).expect(200);
    expect((await as(http().post(`/v1/store/orders/${id}/reorder`)).expect(200)).body).toEqual({
      outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: thali, qty: 2, modifierIds: [] }], dropped: ['Lassi'],
    });
  });

  it('rates a collected order once, and asks for a rating 30 minutes after collection', async () => {
    const open = await order();
    await as(http().post(`/v1/store/orders/${open}/rating`)).send({ stars: 5 }).expect(409);

    await as(http().post('/v1/store/me/devices')).send({ token: 'device-token-1', platform: 'android' }).expect(204);
    const done = await order(true);
    await settle();
    await platformDb().execute(sql`update platform.jobs set run_at = now() where id = ${`${done}:rate`}`);
    await settle();
    expect(push.sent!.filter((p) => p.data.type === 'rate_order')).toHaveLength(1);

    await as(http().post(`/v1/store/orders/${done}/rating`)).send({ stars: 4, comment: 'Good' }).expect(204);
    await as(http().post(`/v1/store/orders/${done}/rating`)).send({ stars: 1 }).expect(409);
    const list = (await as(http().get('/v1/store/me/orders')).expect(200)).body.items;
    expect(list.find((o: { id: string }) => o.id === done).rating).toBe(4);
  });
});
