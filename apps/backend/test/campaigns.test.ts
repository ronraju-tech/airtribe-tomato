import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BATCH, sendableAt } from '../src/modules/campaigns/run.js';
import { push, sms } from '../src/modules/notifications/notifications.public.js';
import { platformDb } from '../src/modules/platform/db.js';
import { runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let owner: string;
const http = () => request(app.getHttpServer());
const admin = (r: request.Test) => r.set('Authorization', `Bearer ${owner}`);
const exec = (q: ReturnType<typeof sql>) => platformDb().execute(q);
// In the past, so jobs scheduled at the fake time are already due for Postgres now().
const NOON_IST = new Date('2026-12-18T06:30:00Z');
/** Fakes Date, then signs in again so the token's times match the fake clock. */
async function at(now: Date) {
  vi.useFakeTimers({ toFake: ['Date'], now });
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
}

async function customer(phone: string, consent: boolean, orders = 0) {
  const c = await customerToken(app, s.a.host, phone);
  await exec(sql`update crm.customers set marketing_consent = ${consent}, order_count = ${orders} where id = ${c.customer.id}`);
  return c;
}
const segment = async (rules: object) => (await admin(http().post('/v1/admin/segments')).send({ name: 'Regulars', rules }).expect(201)).body.id as string;
const campaign = async (body: object) => (await admin(http().post('/v1/admin/campaigns')).send({ name: 'Weekend', channel: 'sms', vars: { message: 'Free dessert' }, ...body }).expect(201)).body;
const runAll = async () => { for (let i = 0; i < 5; i++) await runDueJobs(50); };

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  vi.useRealTimers();
  s = await resetData();
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
});
afterAll(() => stopApp(app));

describe('quiet hours', () => {
  it('keeps 9 AM to 9 PM IST and moves anything else to the next 9 AM', () => {
    expect(sendableAt(NOON_IST)).toEqual(NOON_IST);
    expect(sendableAt(new Date('2026-12-21T16:00:00Z')).toISOString()).toBe('2026-12-22T03:30:00.000Z'); // 9:30 PM IST
    expect(sendableAt(new Date('2026-12-20T20:00:00Z')).toISOString()).toBe('2026-12-21T03:30:00.000Z'); // 1:30 AM IST
    expect(sendableAt(new Date('2026-12-21T03:30:00Z')).toISOString()).toBe('2026-12-21T03:30:00.000Z');
  });
});

describe('segments', () => {
  it('previews only opted-in customers matching the rules', async () => {
    await customer('+919800000001', true, 3);
    await customer('+919800000002', true, 0);
    await customer('+919800000003', false, 5);
    expect((await admin(http().get(`/v1/admin/segments/${await segment({ minOrders: 1 })}/preview`)).expect(200)).body).toEqual({ count: 1 });
    expect((await admin(http().get(`/v1/admin/segments/${await segment({})}/preview`)).expect(200)).body).toEqual({ count: 2 });
    expect((await admin(http().get(`/v1/admin/segments/${await segment({ inactiveDays: 30 })}/preview`)).expect(200)).body).toEqual({ count: 2 });
  });

  it('refuses to delete a segment a campaign uses', async () => {
    const seg = await segment({});
    await campaign({ segmentId: seg });
    await admin(http().delete(`/v1/admin/segments/${seg}`)).expect(409);
  });
});

describe('campaigns', () => {
  it('sends SMS to the segment with the coupon code, once, and records receipts', async () => {
    await at(NOON_IST);
    await customer('+919800000001', true);
    const optedOut = await customer('+919800000002', false);
    const coupon = (await admin(http().post('/v1/admin/coupons')).send({ code: 'DESSERT', kind: 'flat', value: 5000 }).expect(201)).body.id;
    const c = await campaign({ segmentId: await segment({}), couponId: coupon });
    expect(c).toMatchObject({ status: 'draft', templateKey: 'promo_offer' });

    sms.sent!.length = 0;
    const sch = (await admin(http().post(`/v1/admin/campaigns/${c.id}/schedule`)).send({}).expect(200)).body;
    expect(sch).toMatchObject({ status: 'scheduled', scheduledAt: NOON_IST.toISOString() });
    await admin(http().patch(`/v1/admin/campaigns/${c.id}`)).send({ name: 'x' }).expect(409);
    await runAll();

    expect(sms.sent).toHaveLength(1);
    expect(sms.sent![0]).toMatchObject({ to: '+919800000001', dltTemplateId: 'DLT_PROMO_OFFER', vars: [expect.any(String), 'Free dessert', 'DESSERT'] });
    const done = (await admin(http().get(`/v1/admin/campaigns/${c.id}`)).expect(200)).body;
    expect(done).toMatchObject({ status: 'sent', stats: { targeted: 1, sent: 1, delivered: 0, skipped: 0 } });
    expect((await exec(sql`select 1 from crm.campaign_messages where customer_id = ${optedOut.customer.id}`)).rows).toEqual([]);

    const [m] = (await exec(sql`select message_id from crm.campaign_messages where campaign_id = ${c.id}`)).rows as Array<{ message_id: string }>;
    await http().post('/v1/hooks/sms').send({ messageId: m!.message_id, status: 'delivered' }).expect(401);
    await http().post('/v1/hooks/sms').set('X-Webhook-Secret', 'dev-sms-webhook-secret').send({ messageId: m!.message_id, status: 'delivered' }).expect(204);
    expect((await admin(http().get(`/v1/admin/campaigns/${c.id}`)).expect(200)).body.stats).toMatchObject({ sent: 1, delivered: 1 });
  });

  it('holds a late-night schedule until 9 AM and can be cancelled before it starts', async () => {
    await at(new Date('2026-12-17T17:00:00Z')); // 10:30 PM IST
    await customer('+919800000001', true);
    const c = await campaign({ segmentId: await segment({}), channel: 'push' });
    const sch = (await admin(http().post(`/v1/admin/campaigns/${c.id}/schedule`)).send({}).expect(200)).body;
    expect(sch.scheduledAt).toBe('2026-12-18T03:30:00.000Z');
    await admin(http().post(`/v1/admin/campaigns/${c.id}/cancel`)).expect(200);
    await admin(http().post(`/v1/admin/campaigns/${c.id}/cancel`)).expect(409);
    await runAll();
    expect((await admin(http().get(`/v1/admin/campaigns/${c.id}`)).expect(200)).body).toMatchObject({ status: 'cancelled', stats: { targeted: 0 } });
  });

  it('splits large segments into batches and skips customers without a push token', async () => {
    await at(NOON_IST);
    const n = BATCH + 2;
    await exec(sql`insert into crm.customers (id, brand_id, phone, marketing_consent)
      select gen_random_uuid(), ${s.a.id}, '+9197' || lpad(g::text, 8, '0'), true from generate_series(1, ${n}) g`);
    const withToken = await customer('+919800000001', true);
    await http().post('/v1/store/me/devices').set('Host', s.a.host).set('Authorization', `Bearer ${withToken.accessToken}`).send({ token: 'tok-campaign-1', platform: 'android' }).expect(204);
    push.sent!.length = 0;
    const c = await campaign({ segmentId: await segment({}), channel: 'push' });
    await admin(http().post(`/v1/admin/campaigns/${c.id}/schedule`)).send({}).expect(200);
    await runAll();

    const { rows } = await exec(sql`select count(*)::int as n from platform.jobs where id like ${`${c.id}:batch:%`}`);
    expect(rows[0]).toEqual({ n: 2 });
    expect(push.sent).toHaveLength(1);
    expect((await admin(http().get(`/v1/admin/campaigns/${c.id}`)).expect(200)).body).toMatchObject({ status: 'sent', stats: { targeted: n + 1, sent: 1, skipped: n } });
  });
});
