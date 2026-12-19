import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setDeliveryProviders } from '../src/modules/delivery/delivery.js';
import { FakeDelivery } from '../src/modules/delivery/fake.js';
import { transition } from '../src/modules/orders/orders.public.js';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

class OtherFake extends FakeDelivery { override readonly key: string = 'fake2'; }

let app: INestApplication;
let s: Seed;
let token: string;
let item: string;
let addressId: string;
const fake = new FakeDelivery();
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set('Host', s.a.host).set('Authorization', `Bearer ${token}`);
const rows = async (q: ReturnType<typeof sql>) => (await platformDb().execute(q)).rows;
const settle = async () => { for (let i = 0; i < 3; i++) { await relayOutbox(); await runDueJobs(); } };
/** Makes the named job due now and runs everything that follows from it. */
const fire = async (jobId: string) => {
  await settle();
  expect(await rows(sql`update platform.jobs set run_at = now() - interval '1 second' where id = ${jobId} and done_at is null returning id`)).toHaveLength(1);
  await settle();
};
const status = async (orderId: string) => (await rows(sql`select status from orders.orders where id = ${orderId}`))[0]!.status;
const jobsFor = async (orderId: string) =>
  rows(sql`select id, partner, partner_job_id, attempt, status, failure_reason, rider_name from delivery.jobs where order_id = ${orderId} order by attempt`) as Promise<
    { id: string; partner: string; partner_job_id: string; attempt: number; status: string; failure_reason: string | null; rider_name: string | null }[]>;

/** A cash delivery order, accepted by the kitchen, with its first booking done. */
async function accepted() {
  const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'delivery', addressId, items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
  const o = (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body;
  await withBrand(s.a.id, () => transition(o.orderId, 'accept', { type: 'staff' }, { prepTimeMin: 15 }));
  await settle();
  return o.orderId as string;
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  const owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  item = (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Thali', basePricePaise: 29900 }).expect(201)).body.id;
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
  addressId = (await as(http().post('/v1/store/me/addresses')).send({ line1: '12 MG Road', location: { lat: s.a.location.lat + 0.01, lng: s.a.location.lng } }).expect(201)).body.id;
});
afterEach(() => setDeliveryProviders(undefined));
afterAll(() => stopApp(app));

describe('rider booking', () => {
  it('books the fake partner on accept and follows the rider to the door', async () => {
    const orderId = await accepted();
    const [job] = await jobsFor(orderId);
    expect(job).toMatchObject({ partner: 'fake', attempt: 1, status: 'requested' });
    expect((await fake.list()).find((j) => j.partnerJobId === job!.partner_job_id)).toMatchObject({ clientRef: `${orderId}:1`, codAmountPaise: expect.any(Number) });

    await fake.drive(job!.partner_job_id, 'assign');
    await fire(`${job!.id}:poll:1`);
    expect(await status(orderId)).toBe('RIDER_ASSIGNED');
    expect((await jobsFor(orderId))[0]).toMatchObject({ status: 'assigned', rider_name: 'Test Rider' });

    await fake.drive(job!.partner_job_id, 'pickup');
    await fire(`${job!.id}:poll:2`);
    expect(await status(orderId)).toBe('PICKED_UP');

    await fake.drive(job!.partner_job_id, 'deliver');
    await fire(`${job!.id}:poll:3`);
    expect(await status(orderId)).toBe('DELIVERED');
    expect(await rows(sql`select 1 from platform.jobs where id = ${`${job!.id}:poll:4`}`)).toHaveLength(0); // polling stops
    expect((await rows(sql`select count(*)::int as n from delivery.rider_locations where job_id = ${job!.id}`))[0]).toEqual({ n: 3 });
    const types = (await rows(sql`select type from platform.outbox where aggregate_id = ${orderId} and type like 'delivery.%' order by id`)).map((r) => r.type);
    expect(types).toEqual(expect.arrayContaining(['delivery.assigned', 'delivery.picked_up', 'delivery.delivered', 'delivery.update']));
  });

  it('cancels after the assign timeout and raises delivery.exhausted when no partner is left', async () => {
    const orderId = await accepted();
    const [job] = await jobsFor(orderId);
    await fire(`${job!.id}:assign`);
    expect((await jobsFor(orderId))[0]).toMatchObject({ status: 'cancelled', failure_reason: 'ASSIGN_TIMEOUT' });
    expect((await fake.list()).find((j) => j.partnerJobId === job!.partner_job_id)?.status).toBe('cancelled');
    expect(await rows(sql`select 1 from platform.outbox where aggregate_id = ${orderId} and type = 'delivery.exhausted'`)).toHaveLength(1);
    expect(await status(orderId)).toBe('ACCEPTED');
  });

  it('falls back to the next partner when a job fails before pickup', async () => {
    setDeliveryProviders([new FakeDelivery(), new OtherFake()]);
    const orderId = await accepted();
    const [first] = await jobsFor(orderId);
    await fake.drive(first!.partner_job_id, 'fail', 'No riders');
    await fire(`${first!.id}:poll:1`);
    const all = await jobsFor(orderId);
    expect(all.map((j) => [j.partner, j.status])).toEqual([['fake', 'failed'], ['fake2', 'requested']]);
  });

  it('releases the rider when the order is cancelled', async () => {
    const orderId = await accepted();
    await withBrand(s.a.id, () => transition(orderId, 'adminCancel', { type: 'staff' }, { reason: 'Customer called' }));
    await settle();
    expect((await jobsFor(orderId))[0]).toMatchObject({ status: 'cancelled', failure_reason: 'Customer called' });
  });

  it('hands an order to the own rider: cancels the 3PL job, staff record pickup and delivery, the customer sees the rider', async () => {
    const orderId = await accepted();
    const [job] = await jobsFor(orderId);
    const kitchen = (r: request.Test) => r.set('Authorization', `Bearer ${staff}`);
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    const path = `/v1/outlet/${s.a.outletId}/orders/${orderId}`;

    await kitchen(http().post(`${path}/handover`)).send({}).expect(409); // still the partner's job
    const d = (await kitchen(http().post(`${path}/own-rider`)).send({ riderName: 'Ravi', riderPhone: '+919800000001' }).expect(200)).body;
    expect(d).toMatchObject({ partner: 'own', status: 'assigned', riderName: 'Ravi', riderPhoneMasked: '+91******0001' });
    expect((await fake.list()).find((j) => j.partnerJobId === job!.partner_job_id)?.status).toBe('cancelled');
    expect(await status(orderId)).toBe('RIDER_ASSIGNED');
    const card = (await kitchen(http().get(`/v1/outlet/${s.a.outletId}/orders`)).expect(200)).body.items[0];
    expect(card).toMatchObject({ ownRider: true, delivery: { partner: 'own' } });

    await kitchen(http().post(`${path}/handover`)).send({}).expect(200);
    await kitchen(http().post(`${path}/delivered`)).send({}).expect(200);
    await settle();
    expect((await jobsFor(orderId)).map((j) => [j.partner, j.status])).toEqual([['fake', 'cancelled'], ['own', 'delivered']]);
    expect((await as(http().get(`/v1/store/orders/${orderId}`)).expect(200)).body.delivery).toMatchObject({ partner: 'own', status: 'delivered', riderName: 'Ravi' });
  });

  it('shows the 3PL rider and last position on the customer order', async () => {
    const orderId = await accepted();
    const [job] = await jobsFor(orderId);
    await fake.drive(job!.partner_job_id, 'assign');
    await fire(`${job!.id}:poll:1`);
    const d = (await as(http().get(`/v1/store/orders/${orderId}`)).expect(200)).body.delivery;
    expect(d).toMatchObject({ partner: 'fake', status: 'assigned', riderName: 'Test Rider', location: { lat: expect.any(Number), lng: expect.any(Number) } });
  });

  it('books nothing for own-rider outlets', async () => {
    await platformDb().execute(sql`update outlets.outlets set delivery_mode = 'own' where id = ${s.a.outletId}`);
    const orderId = await accepted();
    expect(await jobsFor(orderId)).toEqual([]);
  });
});
