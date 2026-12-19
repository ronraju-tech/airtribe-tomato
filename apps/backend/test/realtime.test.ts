import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let url: string;
let s: Seed;
let sockets: Socket[] = [];
const http = () => request(app.getHttpServer());
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

function socket(token: string): Promise<Socket> {
  const c = connect(url, { path: '/rt', transports: ['websocket'], auth: { token }, reconnection: false });
  sockets.push(c);
  return new Promise((ok, fail) => { c.on('connect', () => ok(c)); c.on('connect_error', fail); });
}
const join = (c: Socket, msg: object) => c.emitWithAck('join', msg) as Promise<{ ok: boolean; room?: string; error?: string }>;
const next = (c: Socket, event: string) => new Promise<Record<string, unknown>>((ok) => c.once(event, ok));
const drain = async () => { await relayOutbox(); await runDueJobs(); };

beforeAll(async () => {
  app = await startApp();
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
});
beforeEach(async () => { s = await resetData(); });
afterEach(() => { sockets.forEach((c) => c.close()); sockets = []; });
afterAll(() => stopApp(app));

describe('realtime', () => {
  it('pushes new and updated orders to the outlet room and status to the customer', async () => {
    const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
    const staffT = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    const item = (await http().post('/v1/admin/items').set(bearer(owner)).send({ name: 'Dal', basePricePaise: 19900 }).expect(201)).body.id;
    const custT = (await customerToken(app, s.a.host, '+919812345678')).accessToken;

    const staff = await socket(staffT);
    expect(await join(staff, { outletId: s.a.outletId })).toEqual({ ok: true, room: `outlet:${s.a.outletId}` });
    const c = { Host: s.a.host, ...bearer(custT) };
    const q = (await http().post('/v1/store/quotes').set(c).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
    const o = (await http().post('/v1/store/orders').set(c).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body;

    const placed = next(staff, 'order.new');
    await drain();
    expect(await placed).toEqual({ orderId: o.orderId, status: 'PLACED' });

    const customer = await socket(custT);
    expect((await join(customer, { orderId: o.orderId })).ok).toBe(true);
    const status = next(customer, 'order.status');
    const updated = next(staff, 'order.updated');
    await http().post(`/v1/outlet/${s.a.outletId}/orders/${o.orderId}/accept`).set(bearer(staffT)).send({ prepTimeMin: 10, version: 0 }).expect(200);
    await drain();
    expect(await status).toEqual({ orderId: o.orderId, status: 'ACCEPTED' });
    expect(await updated).toEqual({ orderId: o.orderId, status: 'ACCEPTED' });
  });

  it('refuses bad tokens and rooms the caller may not join', async () => {
    await expect(socket('nope')).rejects.toThrow(/UNAUTHENTICATED/);
    const staffA = await socket((await staffToken(app, `staff@${s.a.slug}.test`)).accessToken);
    expect(await join(staffA, { outletId: s.b.outletId })).toEqual({ ok: false, error: 'OUTLET_SCOPE' });
    const ownerA = await socket((await staffToken(app, s.a.ownerEmail)).accessToken);
    expect(await join(ownerA, { outletId: s.b.outletId })).toEqual({ ok: false, error: 'NOT_FOUND' });
    const cust = await socket((await customerToken(app, s.a.host, '+919812345678')).accessToken);
    expect(await join(cust, { orderId: uuidv4() })).toEqual({ ok: false, error: 'NOT_FOUND' });
    expect(await join(cust, { outletId: s.a.outletId })).toMatchObject({ ok: false, error: 'VALIDATION_FAILED' });
  });
});
