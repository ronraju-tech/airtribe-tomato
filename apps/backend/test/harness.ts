import type { DeliveryRequest } from '../src/modules/delivery/ports.js';
import type { INestApplication } from '@nestjs/common';
import { Redis } from 'ioredis';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { calls, push, sms } from '../src/modules/notifications/notifications.public.js';
import { closeDb } from '../src/modules/platform/db.js';
import { closeRedis } from '../src/modules/platform/redis.js';
import { seedDemo, type Seed } from '../src/seed.js';
import pg from 'pg';

/** Empties every table and Redis, then seeds the two demo brands. */
export async function resetData(): Promise<Seed> {
  const c = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL });
  await c.connect();
  const { rows } = await c.query<{ t: string }>(`
    select format('%I.%I', schemaname, tablename) as t from pg_tables
    where schemaname in ('tenant','identity','crm','platform','audit','outlets','catalogue','orders','payments','delivery','notifications','analytics')
      and tablename <> 'schema_migrations' and format('%I.%I', schemaname, tablename) <> 'notifications.templates'`);
  if (rows.length) await c.query(`truncate ${rows.map((r) => r.t).join(', ')} cascade`);
  await c.query('delete from notifications.templates where brand_id is not null'); // keep the platform defaults the migration seeded
  await c.end();
  const r = new Redis(process.env.REDIS_URL!);
  await r.flushdb();
  await r.quit();
  sms.sent!.length = 0;
  push.sent!.length = 0;
  push.invalid!.clear();
  calls.made!.length = 0;
  return seedDemo();
}

export async function startApp() {
  const app = await createApp();
  return app;
}

export async function stopApp(app?: INestApplication) {
  await app?.close();
  await closeDb();
  await closeRedis();
}

export const lastOtp = () => sms.sent!.at(-1)!.vars[0]!;

export async function staffToken(app: INestApplication, email: string, brandId?: string | null) {
  const http = request(app.getHttpServer());
  const login = await http.post('/v1/auth/staff/login').send({ email, password: 'password123' }).expect(200);
  const res = await http.post('/v1/auth/staff/verify').send({ requestId: login.body.requestId, otp: lastOtp(), ...(brandId !== undefined ? { brandId } : {}) }).expect(200);
  return res.body as { accessToken: string; refreshToken: string; roles: string[]; brandId: string | null };
}

export async function customerToken(app: INestApplication, host: string, phone: string) {
  const http = request(app.getHttpServer());
  const otp = await http.post('/v1/auth/otp').set('Host', host).send({ phone }).expect(200);
  const res = await http.post('/v1/auth/verify').set('Host', host).send({ requestId: otp.body.requestId, otp: lastOtp(), deviceId: 'test' }).expect(200);
  return res.body as { accessToken: string; refreshToken: string; customer: { id: string } };
}

/** Every route registered on the Express router, as "METHOD /path/:param". */
export function routes(app: INestApplication): string[] {
  const express = app.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } };
  return express.router.stack
    .filter((l) => l.route)
    .flatMap((l) => Object.keys(l.route!.methods).filter((m) => m !== '_all').map((m) => `${m.toUpperCase()} ${l.route!.path}`))
    .sort();
}

/** A delivery request for the fake 3PL. */
export const fakeRequest = (clientRef: string): DeliveryRequest & { clientRef: string } => ({
  clientRef,
  pickup: { name: 'Outlet', phone: '+919800000000', address: 'MG Road', lat: 12.97, lng: 77.59 },
  drop: { name: 'Asha', phone: '+919812345678', address: '12 Park St', lat: 12.99, lng: 77.61 },
  orderValuePaise: 50000, codAmountPaise: 0, itemsSummary: '1 x Classic', readyAt: new Date(),
});
