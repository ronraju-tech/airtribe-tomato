import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FakeDelivery } from '../src/modules/delivery/fake.js';
import { circuitOpen, ProviderError, resetCircuits, vendorFetch } from '../src/modules/platform/platform.public.js';
import { fakeRequest, resetData, staffToken, startApp, stopApp } from './harness.js';


describe('vendorFetch', () => {
  afterEach(() => { vi.unstubAllGlobals(); resetCircuits(); });
  const stub = (...statuses: (number | Error)[]) => {
    const f = vi.fn(async () => { const s = statuses.shift()!; if (s instanceof Error) throw s; return new Response('{}', { status: s }); });
    vi.stubGlobal('fetch', f);
    return f;
  };

  it('retries network errors and 5xx, then succeeds', async () => {
    const f = stub(new Error('reset'), 502, 200);
    expect((await vendorFetch('v', 'https://x.test/a')).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('never retries a 4xx', async () => {
    const f = stub(400, 200);
    expect((await vendorFetch('v', 'https://x.test/a')).status).toBe(400);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('opens the circuit after 5 failures and stops calling', async () => {
    const f = stub(...Array<number>(5).fill(503));
    await expect(vendorFetch('v', 'https://x.test/a', {}, { retries: 4 })).rejects.toBeInstanceOf(ProviderError);
    expect(circuitOpen('v')).toBe(true);
    await expect(vendorFetch('v', 'https://x.test/a')).rejects.toThrow(/circuit open/);
    expect(f).toHaveBeenCalledTimes(5);
    expect(circuitOpen('v', Date.now() + 61_000)).toBe(false); // half-open after 60 s
  });
});

describe('fake 3PL', () => {
  let app: INestApplication;
  beforeAll(async () => { app = await startApp(); });
  afterAll(() => stopApp(app));

  it('moves a job through pickup and delivery, driven by the platform admin', async () => {
    const seed = await resetData();
    const fake = new FakeDelivery();
    const { partnerJobId } = await fake.createJob(fakeRequest('o1:1'));
    expect(await fake.getStatus(partnerJobId)).toBeNull();

    const t = { Authorization: `Bearer ${(await staffToken(app, seed.adminEmail)).accessToken}` };
    const http = () => request(app.getHttpServer());
    const list = await http().get('/v1/platform/fake-3pl/jobs').set(t).expect(200);
    expect(list.body.items.map((j: { partnerJobId: string }) => j.partnerJobId)).toContain(partnerJobId);

    const bad = await http().post(`/v1/platform/fake-3pl/jobs/${partnerJobId}/deliver`).set(t).send({}).expect(409);
    expect(bad.body.error.code).toBe('INVALID_TRANSITION');
    for (const a of ['assign', 'pickup']) await http().post(`/v1/platform/fake-3pl/jobs/${partnerJobId}/${a}`).set(t).send({}).expect(200);

    const s = await fake.getStatus(partnerJobId);
    expect(s).toMatchObject({ status: 'picked_up', rider: { name: 'Test Rider' }, location: { lat: 12.98, lng: 77.6 } });
    await http().post(`/v1/platform/fake-3pl/jobs/${partnerJobId}/deliver`).set(t).send({}).expect(200);
    expect((await fake.getStatus(partnerJobId))?.status).toBe('delivered');
    await http().post(`/v1/platform/fake-3pl/jobs/${partnerJobId}/teleport`).set(t).send({}).expect(400);
  });

  it('cancels and fails jobs', async () => {
    const fake = new FakeDelivery();
    const a = await fake.createJob(fakeRequest('o2:1'));
    await fake.cancelJob(a.partnerJobId, 'assign timeout');
    expect(await fake.getStatus(a.partnerJobId)).toMatchObject({ status: 'cancelled', reason: 'assign timeout' });
    const b = await fake.createJob(fakeRequest('o3:1'));
    await fake.drive(b.partnerJobId, 'fail', 'No riders');
    expect(await fake.getStatus(b.partnerJobId)).toMatchObject({ status: 'failed', reason: 'No riders' });
  });
});
