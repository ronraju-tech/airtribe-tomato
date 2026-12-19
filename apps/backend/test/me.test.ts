import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let token: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test, t = token) => r.set('Host', s.a.host).set('Authorization', `Bearer ${t}`);
const home = () => ({ line1: '12 MG Road', pincode: '560001', location: { lat: s.a.location.lat + 0.01, lng: s.a.location.lng + 0.01 } });

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
});
afterAll(() => stopApp(app));

describe('store /me', () => {
  it('updates the profile and stamps consent', async () => {
    const res = await as(http().patch('/v1/store/me')).send({ name: 'Asha', email: 'asha@example.com', marketingConsent: true }).expect(200);
    expect(res.body).toMatchObject({ name: 'Asha', email: 'asha@example.com', marketingConsent: true, phone: '+919812345678' });
    expect((await as(http().patch('/v1/store/me')).send({ name: null }).expect(200)).body).toMatchObject({ name: null, email: 'asha@example.com' });
    expect((await as(http().patch('/v1/store/me')).send({ email: 'nope' })).status).toBe(400);
    expect((await http().get('/v1/store/me').set('Host', s.a.host)).status).toBe(401);
  });

  it('saves, edits and deletes addresses, only for their owner', async () => {
    const a = (await as(http().post('/v1/store/me/addresses')).send(home()).expect(201)).body;
    expect(a).toMatchObject({ line1: '12 MG Road', label: null, location: home().location });
    const edited = await as(http().patch(`/v1/store/me/addresses/${a.id}`)).send({ label: 'Home' }).expect(200);
    expect(edited.body).toMatchObject({ label: 'Home', line1: '12 MG Road' });

    const other = (await customerToken(app, s.a.host, '+919800000001')).accessToken;
    expect((await as(http().get('/v1/store/me/addresses'), other).expect(200)).body.items).toEqual([]);
    expect((await as(http().patch(`/v1/store/me/addresses/${a.id}`), other).send({ label: 'x' })).status).toBe(404);
    expect((await as(http().delete(`/v1/store/me/addresses/${a.id}`), other)).status).toBe(404);

    expect((await as(http().get('/v1/store/me/addresses')).expect(200)).body.items).toHaveLength(1);
    await as(http().delete(`/v1/store/me/addresses/${a.id}`)).expect(204);
    expect((await as(http().get('/v1/store/me/addresses')).expect(200)).body.items).toEqual([]);
  });

  it('quotes delivery to a saved address and snapshots it', async () => {
    const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
    const item = (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Dal', basePricePaise: 19900 }).expect(201)).body.id;
    const a = (await as(http().post('/v1/store/me/addresses')).send(home()).expect(201)).body;
    const body = { outletId: s.a.outletId, type: 'delivery', addressId: a.id, items: [{ itemId: item, qty: 1 }] };
    const q = await as(http().post('/v1/store/quotes')).send(body).expect(200);
    expect(q.body.deliveryFeePaise).toBeGreaterThanOrEqual(3000);
    // Guests can't use an address id, and the body takes one drop location, not both.
    expect((await http().post('/v1/store/quotes').set('Host', s.a.host).send(body)).status).toBe(401);
    expect((await as(http().post('/v1/store/quotes')).send({ ...body, deliverTo: home().location })).status).toBe(400);
    const other = (await customerToken(app, s.a.host, '+919800000001')).accessToken;
    expect((await as(http().post('/v1/store/quotes'), other).send(body)).status).toBe(404);
  });
});
