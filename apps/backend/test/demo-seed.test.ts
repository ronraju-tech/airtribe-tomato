import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_BRANDS } from '../src/demo-data.js';
import { seedDemoData } from '../src/demo-seed.js';
import { lastOtp, resetData, startApp, stopApp } from './harness.js';

let app: INestApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await startApp();
  await resetData();
});
afterAll(() => stopApp(app));

describe('demo seed', () => {
  it('is safe to run twice and serves every outlet menu', async () => {
    await seedDemoData('demo-pass-1');
    const second = await seedDemoData();
    expect(second.brands).toHaveLength(DEMO_BRANDS.length);
    const brands = await http().get('/v1/store/brand').set('Host', 'spice-route.localhost').expect(200);
    expect(brands.body.name).toBe('Spice Route Kitchen');
    for (const b of second.brands) {
      for (const o of b.outlets) {
        const res = await http().get(`/v1/store/outlets/${o.outletId}/menu`).set('Host', `${DEMO_BRANDS.find((d) => d.name === b.brand)!.slug}.localhost`).expect(200);
        const count = res.body.categories.reduce((n: number, c: { items: unknown[] }) => n + c.items.length, 0);
        expect(count).toBe(DEMO_BRANDS.find((d) => d.name === b.brand)!.menu.reduce((n, c) => n + c.items.length, 0));
      }
    }
    const bandra = second.brands[0]!.outlets.find((o) => o.name.includes('Bandra'))!;
    const menu = await http().get(`/v1/store/outlets/${bandra.outletId}/menu`).set('Host', 'spice-route.localhost').expect(200);
    const butterChicken = menu.body.categories.flatMap((c: { items: Array<{ name: string; pricePaise: number }> }) => c.items).find((i: { name: string }) => i.name === 'Butter Chicken');
    expect(butterChicken.pricePaise).toBe(28900);
  });

  it('keeps the password when re-run without one, and the demo OTP signs a demo account in', async () => {
    const email = 'owner.spice-route@demo.airtribe.test';
    const login = await http().post('/v1/auth/staff/login').send({ email, password: 'demo-pass-1' }).expect(200);
    const res = await http().post('/v1/auth/staff/verify').send({ requestId: login.body.requestId, otp: '246810' }).expect(200);
    expect(res.body.roles).toContain('brand_owner');
  });

  it('gives the demo customer phone the demo OTP, and no other phone', async () => {
    const host = 'spice-route.localhost';
    const sent = await http().post('/v1/auth/otp').set('Host', host).send({ phone: '+919000000000' }).expect(200);
    const res = await http().post('/v1/auth/verify').set('Host', host).send({ requestId: sent.body.requestId, otp: '246810', deviceId: 'd' }).expect(200);
    expect(res.body.customer.phone).toBe('+919000000000');
    await http().post('/v1/auth/otp').set('Host', host).send({ phone: '+919812300000' }).expect(200);
    expect(lastOtp()).not.toBe('246810');
  });

  it('never uses the demo OTP for other accounts', async () => {
    const login = await http().post('/v1/auth/staff/login').send({ email: 'owner@masala-zone.test', password: 'password123' }).expect(200);
    expect(lastOtp()).not.toBe('246810');
    await http().post('/v1/auth/staff/verify').send({ requestId: login.body.requestId, otp: '246810' }).expect(401);
  });
});
