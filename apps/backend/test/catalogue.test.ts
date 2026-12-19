import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let owner: string;
const http = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const drain = async () => { await relayOutbox(); await runDueJobs(); };
const menu = () => http().get(`/v1/store/outlets/${s.a.outletId}/menu`).set('Host', s.a.host);

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => { s = await resetData(); owner = (await staffToken(app, s.a.ownerEmail)).accessToken; });
afterAll(() => stopApp(app));

async function dish() {
  const cat = await http().post('/v1/admin/categories').set(auth(owner)).send({ name: 'Mains' }).expect(201);
  const item = await http().post('/v1/admin/items').set(auth(owner)).send({ name: 'Paneer Tikka', basePricePaise: 24000, categoryId: cat.body.id, vegType: 'veg' }).expect(201);
  const group = await http().post('/v1/admin/modifier-groups').set(auth(owner)).send({ name: 'Spice', minSelect: 1, maxSelect: 1 }).expect(201);
  const mod = await http().post('/v1/admin/modifiers').set(auth(owner)).send({ groupId: group.body.id, name: 'Hot', pricePaise: 0 }).expect(201);
  await http().put(`/v1/admin/items/${item.body.id}/modifier-groups`).set(auth(owner)).send({ groupIds: [group.body.id] }).expect(200);
  await drain();
  return { cat: cat.body, item: item.body, group: group.body, mod: mod.body };
}

describe('catalogue and menu', () => {
  it('serves the outlet menu with modifiers and an ETag', async () => {
    const d = await dish();
    const res = await menu().expect(200);
    expect(res.body.outletStatus).toBe('open');
    const item = res.body.categories[0].items[0];
    expect(item).toMatchObject({ id: d.item.id, pricePaise: 24000, inStock: true });
    expect(item.modifierGroups[0].modifiers[0].id).toBe(d.mod.id);
    await menu().set('If-None-Match', res.headers.etag!).expect(304);
  });

  it('applies outlet overrides and stock after the invalidation job runs', async () => {
    const d = await dish();
    await menu().expect(200); // warm the cache
    await http().put(`/v1/admin/outlets/${s.a.outletId}/items/${d.item.id}`).set(auth(owner)).send({ priceOverridePaise: 26000, available: true }).expect(200);
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    await http().patch(`/v1/outlet/${s.a.outletId}/stock`).set(auth(staff)).send({ modifiers: [{ modifierId: d.mod.id, outOfStockUntil: new Date(Date.now() + 3_600_000).toISOString() }] }).expect(200);
    await drain();
    const item = (await menu().expect(200)).body.categories[0].items[0];
    expect(item.pricePaise).toBe(26000);
    expect(item.modifierGroups[0].modifiers[0].inStock).toBe(false);

    await http().put(`/v1/admin/outlets/${s.a.outletId}/items/${d.item.id}`).set(auth(owner)).send({ priceOverridePaise: null, available: false }).expect(200);
    await drain();
    expect((await menu().expect(200)).body.categories).toEqual([]);
  });

  it('patch only changes the fields sent', async () => {
    const d = await dish();
    const res = await http().patch(`/v1/admin/items/${d.item.id}`).set(auth(owner)).send({ name: 'Paneer Tikka Masala' }).expect(200);
    expect(res.body).toMatchObject({ name: 'Paneer Tikka Masala', basePricePaise: 24000, vegType: 'veg', modifierGroupIds: [d.group.id] });
  });

  it('issues photo upload tokens for the item and only saves Blob URLs under its path', async () => {
    const d = await dish();
    const up = await http().post(`/v1/admin/items/${d.item.id}/photo-upload`).set(auth(owner)).send({ contentType: 'image/webp' }).expect(200);
    expect(up.body.pathname).toBe(`brands/${s.a.id}/items/${d.item.id}.webp`);
    expect(up.body.clientToken).toMatch(/^vercel_blob_client_/);
    const good = `https://teststore.public.blob.vercel-storage.com/brands/${s.a.id}/items/${d.item.id}-AbC123.webp`;
    expect((await http().put(`/v1/admin/items/${d.item.id}/photo`).set(auth(owner)).send({ url: good }).expect(200)).body.photoKey).toBe(good);
    for (const bad of [`https://evil.example/brands/${s.a.id}/items/${d.item.id}.webp`, `https://teststore.public.blob.vercel-storage.com/brands/${s.b.id}/items/x.webp`]) {
      expect((await http().put(`/v1/admin/items/${d.item.id}/photo`).set(auth(owner)).send({ url: bad })).status).toBe(400);
    }
  });

  it('refuses another brand\'s ids as references', async () => {
    const bOwner = (await staffToken(app, s.b.ownerEmail)).accessToken;
    const bCat = await http().post('/v1/admin/categories').set(auth(bOwner)).send({ name: 'Burgers' }).expect(201);
    expect((await http().post('/v1/admin/items').set(auth(owner)).send({ name: 'X', basePricePaise: 100, categoryId: bCat.body.id })).status).toBe(404);
  });
});

describe('outlets and serviceability', () => {
  const near = () => ({ lat: s.a.location.lat + 0.01, lng: s.a.location.lng + 0.01 });

  it('quotes the serving outlet inside its zone', async () => {
    const res = await http().post('/v1/store/serviceability').set('Host', s.a.host).send(near()).expect(200);
    expect(res.body.outletId).toBe(s.a.outletId);
    expect(res.body.distanceKm).toBeGreaterThan(1);
    expect(res.body.deliveryFeePaise).toBeGreaterThanOrEqual(3000);
  });

  it('says NOT_SERVICEABLE outside every zone and OUTLET_CLOSED when the outlet is closed', async () => {
    const far = await http().post('/v1/store/serviceability').set('Host', s.a.host).send({ lat: 28.61, lng: 77.2 });
    expect(far.body.error.code).toBe('NOT_SERVICEABLE');
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    await http().put(`/v1/outlet/${s.a.outletId}/status`).set(auth(staff)).send({ status: 'closed' }).expect(200);
    const closed = await http().post('/v1/store/serviceability').set('Host', s.a.host).send(near());
    expect(closed.body.error.code).toBe('OUTLET_CLOSED');
  });

  it('keeps outlet staff to their own outlet', async () => {
    const created = await http().post('/v1/admin/outlets').set(auth(owner)).send({
      name: 'Second', address: 'Somewhere', location: s.a.location, gstin: '29ABCDE1234F1Z5', fssaiNo: '12345678901234',
    }).expect(201);
    expect(created.body).toMatchObject({ status: 'closed', deliveryMode: '3pl', codEnabled: true });
    const staff = (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;
    const res = await http().put(`/v1/outlet/${created.body.id}/status`).set(auth(staff)).send({ status: 'open' });
    expect(res.body.error.code).toBe('OUTLET_SCOPE');
  });

  it('stores zones as GeoJSON and rejects a bad polygon', async () => {
    const { lat, lng } = s.a.location;
    const area = { type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.01, lat], [lng + 0.01, lat + 0.01], [lng, lat]]] };
    const z = await http().post(`/v1/admin/outlets/${s.a.outletId}/zones`).set(auth(owner)).send({ area, feeRule: { basePaise: 2000 }, priority: 5 }).expect(201);
    const list = await http().get(`/v1/admin/outlets/${s.a.outletId}/zones`).set(auth(owner)).expect(200);
    expect(list.body.items.find((x: { id: string }) => x.id === z.body.id).area.type).toBe('Polygon');
    const bad = { type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.01, lat + 0.01], [lng, lat + 0.02], [lng + 0.01, lat], [lng, lat]]] };
    expect((await http().post(`/v1/admin/outlets/${s.a.outletId}/zones`).set(auth(owner)).send({ area: bad, feeRule: { basePaise: 1 } })).status).toBe(400);
  });
});
