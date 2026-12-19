import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let customer: string;
let staff: string;
let owner: string;
let item: string;
const http = () => request(app.getHttpServer());
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const base = () => `/v1/outlet/${s.a.outletId}`;

async function order(paymentMethod: 'online' | 'cod', type: 'takeaway' | 'delivery' = 'takeaway') {
  const c = { Host: s.a.host, ...bearer(customer) };
  let addressId: string | undefined;
  if (type === 'delivery') addressId = (await http().post('/v1/store/me/addresses').set(c).send({ line1: '12 MG Road', location: { lat: s.a.location.lat + 0.01, lng: s.a.location.lng } }).expect(201)).body.id;
  const q = (await http().post('/v1/store/quotes').set(c).send({ outletId: s.a.outletId, type, addressId, items: [{ itemId: item, qty: 2 }] }).expect(200)).body;
  return (await http().post('/v1/store/orders').set(c).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod, customerNote: 'Less spicy' }).expect(201)).body;
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
  item = (await http().post('/v1/admin/items').set(bearer(owner)).send({ name: 'Paneer Bowl', basePricePaise: 24900 }).expect(201)).body.id;
  customer = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
  await http().patch('/v1/store/me').set('Host', s.a.host).set(bearer(customer)).send({ name: 'Asha Rao' }).expect(200);
});
afterAll(() => stopApp(app));

describe('outlet console', () => {
  it('shows paid orders in the inbox with detail, masked phone and timeline', async () => {
    const cod = await order('cod');
    await order('online'); // unpaid: not in the inbox
    const list = (await http().get(`${base()}/orders`).set(bearer(staff)).expect(200)).body.items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: cod.orderId, status: 'PLACED', customerNote: 'Less spicy', version: 0, items: [{ name: 'Paneer Bowl', qty: 2, modifiers: [] }] });
    const d = (await http().get(`${base()}/orders/${cod.orderId}`).set(bearer(staff)).expect(200)).body;
    expect(d.customer).toEqual({ firstName: 'Asha', phoneMasked: '+91******5678' });
    expect(d.timeline).toMatchObject([{ status: 'PLACED', actorType: 'customer' }]);
    expect((await http().get(`${base()}/orders/${uuidv4()}`).set(bearer(staff))).status).toBe(404);
  });

  it('runs a takeaway order through accept, ready and collected, and sums the day', async () => {
    const o = await order('cod');
    const act = (path: string, body: object, t = staff) => http().post(`${base()}/orders/${o.orderId}/${path}`).set(bearer(t)).send(body);
    expect((await act('accept', { prepTimeMin: 20, version: 0 }, owner)).status).toBe(403); // brand owners don't run the kitchen
    expect((await act('accept', { prepTimeMin: 20, version: 3 })).body.error.code).toBe('VERSION_CONFLICT');
    expect((await act('accept', { prepTimeMin: 20, version: 0 }).expect(200)).body).toMatchObject({ status: 'ACCEPTED', prepTimeMin: 20, version: 1 });
    expect((await act('ready', {}).expect(200)).body.status).toBe('READY');
    expect((await act('handover', { version: 2 }).expect(200)).body.status).toBe('COMPLETED');
    const sum = (await http().get(`${base()}/summary`).set(bearer(owner)).expect(200)).body;
    expect(sum).toMatchObject({ orders: 1, completed: 1, open: 0 });
    expect(sum.salesPaise).toBeGreaterThan(0);
    expect((await http().get(`${base()}/summary`).set(bearer(staff))).status).toBe(403); // outlet staff don't see reports
    expect((await http().get(`${base()}/summary?date=2020-01-01`).set(bearer(owner)).expect(200)).body).toMatchObject({ orders: 0, salesPaise: 0 });
  });

  it('rejects with a listed reason only', async () => {
    const o = await order('cod');
    expect((await http().post(`${base()}/orders/${o.orderId}/reject`).set(bearer(staff)).send({ reason: 'meh', version: 0 })).status).toBe(400);
    const r = await http().post(`${base()}/orders/${o.orderId}/reject`).set(bearer(staff)).send({ reason: 'KITCHEN_BUSY', version: 0 }).expect(200);
    expect(r.body.status).toBe('REJECTED');
    expect((await http().get(`${base()}/orders`).set(bearer(staff))).body.items).toEqual([]);
  });

  it('leaves 3PL pickup to the partner', async () => {
    const o = await order('cod', 'delivery');
    await http().post(`${base()}/orders/${o.orderId}/accept`).set(bearer(staff)).send({ prepTimeMin: 15, version: 0 }).expect(200);
    expect((await http().post(`${base()}/orders/${o.orderId}/handover`).set(bearer(staff)).send({})).body.error.code).toBe('INVALID_TRANSITION');
    expect((await http().post(`${base()}/orders/${o.orderId}/delivered`).set(bearer(staff)).send({})).body.error.code).toBe('INVALID_TRANSITION');
  });
});
