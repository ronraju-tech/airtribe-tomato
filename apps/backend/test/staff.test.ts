import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Seed } from '../src/seed.js';
import { lastOtp, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let owner: string;
const http = () => request(app.getHttpServer());
const admin = (r: request.Test, t = owner) => r.set('Authorization', `Bearer ${t}`);
const newStaff = { name: 'Asha', email: 'Asha@Example.test', phone: '+919811100001', password: 'long-password-1' };

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
});
afterAll(() => stopApp(app));

describe('staff admin', () => {
  it('adds outlet staff who can then log in to that outlet only', async () => {
    const m = (await admin(http().post('/v1/admin/staff')).send({ ...newStaff, roles: [{ role: 'outlet_staff', outletId: s.a.outletId }] }).expect(201)).body;
    expect(m).toMatchObject({ email: 'asha@example.test', roles: [{ role: 'outlet_staff', outletId: s.a.outletId }] });
    await admin(http().post('/v1/admin/staff')).send({ ...newStaff, roles: [{ role: 'brand_manager' }] }).expect(400); // email taken

    const login = await http().post('/v1/auth/staff/login').send({ email: 'asha@example.test', password: 'long-password-1' }).expect(200);
    const t = (await http().post('/v1/auth/staff/verify').send({ requestId: login.body.requestId, otp: lastOtp() }).expect(200)).body.accessToken;
    await http().get(`/v1/outlet/${s.a.outletId}/orders`).set('Authorization', `Bearer ${t}`).expect(200);
    await admin(http().get('/v1/admin/staff'), t).expect(403); // only owners manage staff
  });

  it('replaces roles, removes from the brand, and keeps the owner from locking themselves out', async () => {
    const m = (await admin(http().post('/v1/admin/staff')).send({ ...newStaff, roles: [{ role: 'outlet_staff', outletId: s.a.outletId }] }).expect(201)).body;
    expect((await admin(http().put(`/v1/admin/staff/${m.id}/roles`)).send({ roles: [{ role: 'brand_manager' }, { role: 'brand_manager' }] }).expect(200)).body.roles)
      .toEqual([{ role: 'brand_manager', outletId: null }]);
    expect((await admin(http().put(`/v1/admin/staff/${m.id}/roles`)).send({ roles: [] }).expect(200)).body.roles).toEqual([]);
    expect((await admin(http().get('/v1/admin/staff')).expect(200)).body.items.map((x: { id: string }) => x.id)).not.toContain(m.id);

    await admin(http().put(`/v1/admin/staff/${s.a.ownerId}/roles`)).send({ roles: [{ role: 'brand_manager' }] }).expect(400);
  });
});
