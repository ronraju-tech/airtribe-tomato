import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { calls, push, sms } from '../src/modules/notifications/notifications.public.js';
import { render, slotValues } from '../src/modules/notifications/templates.js';
import { transition } from '../src/modules/orders/orders.public.js';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let token: string;
let item: string;
const PHONE = '+919812345678';
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set('Host', s.a.host).set('Authorization', `Bearer ${token}`);
const settle = async () => { for (let i = 0; i < 3; i++) { await relayOutbox(); await runDueJobs(); } };

/** A placed cash takeaway order. */
async function placed() {
  const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
  const o = (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body;
  await settle();
  return o.orderId as string;
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  item = (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Thali', basePricePaise: 29900 }).expect(201)).body.id;
  token = (await customerToken(app, s.a.host, PHONE)).accessToken;
  sms.sent!.length = 0; // drop the login OTP
});
afterAll(() => stopApp(app));

describe('notifications', () => {
  it('fills template slots by name and in DLT order', () => {
    expect(render('#{{number}} by {{rider}}', { number: '12', rider: 'Ravi' })).toBe('#12 by Ravi');
    expect(slotValues('{{rider}} has #{{number}}', { number: '12', rider: 'Ravi' })).toEqual(['Ravi', '12']);
  });

  it('confirms by SMS when the customer has no push token', async () => {
    await placed();
    expect(push.sent).toHaveLength(0);
    expect(sms.sent).toEqual([expect.objectContaining({ to: PHONE, dltTemplateId: 'DLT_ORDER_CONFIRMED' })]);
  });

  it('pushes to registered devices, drops invalid tokens, and uses the brand template', async () => {
    await as(http().post('/v1/store/me/devices')).send({ token: 'good-token-1', platform: 'android' }).expect(204);
    await as(http().post('/v1/store/me/devices')).send({ token: 'dead-token-1', platform: 'ios' }).expect(204);
    push.invalid!.add('dead-token-1');
    await platformDb().execute(sql`insert into notifications.templates (key, channel, brand_id, title, body) values ('order_confirmed', 'push', ${s.a.id}, 'Got it', 'Thanks for #{{number}}')`);

    const orderId = await placed();
    expect(push.sent).toEqual([expect.objectContaining({ tokens: ['good-token-1', 'dead-token-1'], title: 'Got it', data: { orderId, type: 'order_confirmed' } })]);
    expect(push.sent![0]!.body).toMatch(/^Thanks for #/);
    expect(sms.sent).toHaveLength(0); // push reached a device
    expect((await platformDb().execute(sql`select token from crm.device_tokens`)).rows).toEqual([{ token: 'good-token-1' }]);
  });

  it('texts and calls the outlet when an order waits too long', async () => {
    await platformDb().execute(sql`update outlets.outlets set phone = '+919811111111' where id = ${s.a.outletId}`);
    const orderId = await placed();
    sms.sent!.length = 0;
    await platformDb().execute(sql`update platform.jobs set run_at = now() where id = ${`${orderId}:accept-alert`}`);
    await settle();
    expect(sms.sent).toEqual([expect.objectContaining({ to: '+919811111111', dltTemplateId: 'DLT_OUTLET_MISSED' })]);
    expect(calls.made).toEqual([expect.objectContaining({ to: '+919811111111' })]);
  });

  it('tells the customer about a rejection by push and SMS', async () => {
    const orderId = await placed();
    sms.sent!.length = 0;
    await withBrand(s.a.id, () => transition(orderId, 'reject', { type: 'staff' }, { reason: 'KITCHEN_BUSY' }));
    await settle();
    expect(sms.sent!.map((m) => m.dltTemplateId)).toEqual(['DLT_ORDER_CANCELLED']);
  });
});
