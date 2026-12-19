import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Seed } from '../src/seed.js';
import { customerToken, lastOtp, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let seed: Seed;
const http = () => request(app.getHttpServer());

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => { seed = await resetData(); });
afterAll(() => stopApp(app));

describe('customer OTP login', () => {
  it('creates the customer on first login and reuses it after', async () => {
    const first = await customerToken(app, seed.a.host, '+919812345678');
    const again = await customerToken(app, seed.a.host, '+919812345678');
    expect(again.customer.id).toBe(first.customer.id);
    const other = await customerToken(app, seed.b.host, '+919812345678');
    expect(other.customer.id).not.toBe(first.customer.id); // accounts are per brand
  });

  it('rejects a wrong OTP and burns the request after 5 tries', async () => {
    const { body } = await http().post('/v1/auth/otp').set('Host', seed.a.host).send({ phone: '+919812345678' }).expect(200);
    const wrong = lastOtp() === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const res = await http().post('/v1/auth/verify').set('Host', seed.a.host).send({ requestId: body.requestId, otp: wrong, deviceId: 'd' });
      expect(res.body.error.code).toBe('OTP_INVALID');
    }
    const res = await http().post('/v1/auth/verify').set('Host', seed.a.host).send({ requestId: body.requestId, otp: lastOtp(), deviceId: 'd' });
    expect(res.status).toBe(401);
  });

  it('limits OTP sends to 3 per phone per 10 minutes', async () => {
    for (let i = 0; i < 3; i++) await http().post('/v1/auth/otp').set('Host', seed.a.host).send({ phone: '+919811111111' }).expect(200);
    const res = await http().post('/v1/auth/otp').set('Host', seed.a.host).send({ phone: '+919811111111' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });

  it('validates the phone with the contracts schema', async () => {
    const res = await http().post('/v1/auth/otp').set('Host', seed.a.host).send({ phone: '12345' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.traceId).toBeTruthy();
  });

  it('returns 404 for an unknown host', async () => {
    const res = await http().get('/v1/store/brand').set('Host', 'nobody.localhost');
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('refresh tokens', () => {
  it('rotates, and reuse of a rotated token revokes the whole family', async () => {
    const s = await customerToken(app, seed.a.host, '+919812345678');
    const r1 = await http().post('/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(s.refreshToken);
    const reuse = await http().post('/v1/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(reuse.status).toBe(401);
    const afterReuse = await http().post('/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken });
    expect(afterReuse.status).toBe(401);
  });

  it('logout revokes the token', async () => {
    const s = await customerToken(app, seed.a.host, '+919812345678');
    await http().post('/v1/auth/logout').send({ refreshToken: s.refreshToken }).expect(204);
    await http().post('/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
  });
});

describe('staff login', () => {
  it('needs password then OTP, and the token carries brand and roles', async () => {
    const s = await staffToken(app, seed.a.ownerEmail);
    expect(s.brandId).toBe(seed.a.id);
    expect(s.roles).toEqual(['brand_owner']);
    const me = await http().get('/v1/admin/brand').set('Authorization', `Bearer ${s.accessToken}`).expect(200);
    expect(me.body.id).toBe(seed.a.id);
  });

  it('gives the same error for an unknown email and a wrong password', async () => {
    const a = await http().post('/v1/auth/staff/login').send({ email: 'nobody@x.test', password: 'password123' });
    const b = await http().post('/v1/auth/staff/login').send({ email: seed.a.ownerEmail, password: 'wrong' });
    expect(a.status).toBe(401);
    expect(b.body.error).toMatchObject({ code: a.body.error.code, message: a.body.error.message });
  });

  it('outlet staff cannot use the brand admin API', async () => {
    const s = await staffToken(app, `staff@${seed.a.slug}.test`);
    const res = await http().get('/v1/admin/brand').set('Authorization', `Bearer ${s.accessToken}`);
    expect(res.status).toBe(403);
  });

  it('rejects a tampered token', async () => {
    const s = await staffToken(app, seed.a.ownerEmail);
    const [h, p, sig] = s.accessToken.split('.');
    const forged = [h, Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), bid: seed.b.id })).toString('base64url'), sig].join('.');
    const res = await http().get('/v1/admin/brand').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('suspending a brand locks its staff out at once', async () => {
    const admin = await staffToken(app, seed.adminEmail);
    const owner = await staffToken(app, seed.a.ownerEmail);
    await http().get('/v1/admin/brand').set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    await http().put(`/v1/platform/brands/${seed.a.id}/status`).set('Authorization', `Bearer ${admin.accessToken}`).send({ status: 'suspended' }).expect(200);
    const res = await http().get('/v1/admin/brand').set('Authorization', `Bearer ${owner.accessToken}`);
    expect(res.status).toBe(403);
  });
});
