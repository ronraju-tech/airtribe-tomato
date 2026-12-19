import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Seed } from '../src/seed.js';
import { customerToken, lastOtp, resetData, routes, staffToken, startApp, stopApp } from './harness.js';

/*
 * Cross-brand suite (T10, LLD 7.3). Every route the app serves must have an entry here: a check that brand A's
 * caller cannot read or change brand B, or a stated reason the route holds no brand data. A new route without
 * an entry fails the suite.
 */

let app: INestApplication;
let seed: Seed;
const http = () => request(app.getHttpServer());
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

type Check = (s: Seed) => Promise<void>;
const NO_BRAND_DATA = (reason: string) => reason;

const CASES: Record<string, Check | string> = {
  'GET /v1/health': NO_BRAND_DATA('liveness only'),
  'POST /v1/auth/staff/login': NO_BRAND_DATA('staff are global; brand comes in at the OTP step'),
  'POST /v1/auth/logout': NO_BRAND_DATA('revokes the presented token only'),

  'POST /v1/auth/otp': async (s) => {
    // An OTP requested on brand A cannot be redeemed on brand B.
    const { body } = await http().post('/v1/auth/otp').set('Host', s.a.host).send({ phone: '+919812345678' }).expect(200);
    const res = await http().post('/v1/auth/verify').set('Host', s.b.host).send({ requestId: body.requestId, otp: lastOtp(), deviceId: 'x' });
    expect(res.body.error.code).toBe('OTP_INVALID');
  },
  'POST /v1/auth/verify': 'covered by POST /v1/auth/otp',
  'POST /v1/auth/staff/verify': async (s) => {
    const login = await http().post('/v1/auth/staff/login').send({ email: s.a.ownerEmail, password: 'password123' }).expect(200);
    const res = await http().post('/v1/auth/staff/verify').send({ requestId: login.body.requestId, otp: lastOtp(), brandId: s.b.id });
    expect(res.status).toBe(403);
  },
  'POST /v1/auth/refresh': async (s) => {
    const c = await customerToken(app, s.a.host, '+919812345678');
    const r = await http().post('/v1/auth/refresh').send({ refreshToken: c.refreshToken }).expect(200);
    const payload = JSON.parse(Buffer.from(r.body.accessToken.split('.')[1], 'base64url').toString());
    expect(payload.bid).toBe(s.a.id);
  },
  'GET /v1/store/brand': async (s) => {
    const anon = await http().get('/v1/store/brand').set('Host', s.b.host).expect(200);
    expect(anon.body.id).toBe(s.b.id);
  },
  'GET /v1/admin/brand': async (s) => {
    const t = await staffToken(app, s.a.ownerEmail);
    const res = await http().get('/v1/admin/brand').set('Host', s.b.host).set('X-Brand-Id', s.b.id).set(bearer(t.accessToken)).expect(200);
    expect(res.body.id).toBe(s.a.id); // brand always comes from the token
    const c = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().get('/v1/admin/brand').set(bearer(c.accessToken))).status).toBe(403);
  },
  'PATCH /v1/admin/brand': async (s) => {
    const t = await staffToken(app, s.a.ownerEmail);
    await http().patch('/v1/admin/brand').set('X-Brand-Id', s.b.id).set(bearer(t.accessToken)).send({ name: 'Renamed' }).expect(200);
    const b = await http().get('/v1/store/brand').set('Host', s.b.host).expect(200);
    expect(b.body.name).toBe('Burger Barn');
  },
  'GET /v1/platform/brands': async (s) => platformOnly(s, (t) => http().get('/v1/platform/brands').set(bearer(t))),
  'POST /v1/platform/brands': async (s) => platformOnly(s, (t) => http().post('/v1/platform/brands').set(bearer(t)).send({ slug: 'x1', name: 'X', plan: 'starter', orderPrefix: 'XX' })),
  'PUT /v1/platform/brands/:brandId/status': async (s) => platformOnly(s, (t) => http().put(`/v1/platform/brands/${s.b.id}/status`).set(bearer(t)).send({ status: 'suspended' })),
  'POST /v1/platform/brands/:brandId/domains': async (s) => platformOnly(s, (t) => http().post(`/v1/platform/brands/${s.b.id}/domains`).set(bearer(t)).send({ host: 'evil.test' })),
  'PUT /v1/platform/brands/:brandId/flags': async (s) => platformOnly(s, (t) => http().put(`/v1/platform/brands/${s.b.id}/flags`).set(bearer(t)).send({ flags: { x: true } })),
};

/** Brand owner and outlet staff of brand A are refused; the platform admin is allowed. */
async function platformOnly(s: Seed, call: (token: string) => request.Test) {
  for (const email of [s.a.ownerEmail, `staff@${s.a.slug}.test`]) {
    const t = await staffToken(app, email);
    expect((await call(t.accessToken)).status).toBe(403);
  }
  const admin = await staffToken(app, s.adminEmail);
  expect((await call(admin.accessToken)).status).toBeLessThan(300);
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => { seed = await resetData(); });
afterAll(() => stopApp(app));

describe('cross-brand isolation', () => {
  it('has a case for every route', () => {
    const all = routes(app);
    expect(all.length).toBeGreaterThanOrEqual(Object.keys(CASES).length);
    expect(all.filter((r) => !(r in CASES))).toEqual([]);
  });

  for (const [route, check] of Object.entries(CASES)) {
    if (typeof check === 'function') it(route, () => check(seed));
  }
});
