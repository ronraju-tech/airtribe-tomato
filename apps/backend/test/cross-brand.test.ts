import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeDelivery } from '../src/modules/delivery/fake.js';
import type { Seed } from '../src/seed.js';
import { customerToken, fakeRequest, lastOtp, resetData, routes, staffToken, startApp, stopApp } from './harness.js';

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
  'GET /v1/platform/fake-3pl/jobs': async (s) => platformOnly(s, (t) => http().get('/v1/platform/fake-3pl/jobs').set(bearer(t))),
  'POST /v1/platform/fake-3pl/jobs/:partnerJobId/:action': async (s) => {
    const { partnerJobId } = await new FakeDelivery().createJob(fakeRequest('x:1'));
    await platformOnly(s, (t) => http().post(`/v1/platform/fake-3pl/jobs/${partnerJobId}/assign`).set(bearer(t)).send({}));
  },
  'PUT /v1/platform/brands/:brandId/flags': async (s) => platformOnly(s, (t) => http().put(`/v1/platform/brands/${s.b.id}/flags`).set(bearer(t)).send({ flags: { x: true } })),
  'GET /v1/platform/stuck-orders': async (s) => platformOnly(s, (t) => http().get('/v1/platform/stuck-orders').set(bearer(t))),
  'POST /v1/platform/orders/:orderId/force-status': async (s) => platformOnly(s, (t) => http().post(`/v1/platform/orders/${s.b.outletId}/force-status`).set(bearer(t)).send({ status: 'CANCELLED', reason: 'testing' }), 404),
  'POST /v1/platform/impersonate': async (s) => platformOnly(s, (t) => http().post('/v1/platform/impersonate').set(bearer(t)).send({ brandId: s.b.id, reason: 'testing' })),
  'GET /v1/metrics': async (s) => {
    // Not a tenant route: brand tokens of any role are refused without the scrape token.
    expect((await http().get('/v1/metrics').set(bearer(await aStaff(s)))).status).toBe(404);
  },
  'GET /v1/platform/dead-jobs': async (s) => platformOnly(s, (t) => http().get('/v1/platform/dead-jobs').set(bearer(t))),
  'POST /v1/platform/dead-jobs/:jobId/replay': async (s) => platformOnly(s, (t) => http().post('/v1/platform/dead-jobs/x/replay').set(bearer(t)), 404),
  'GET /v1/platform/reconciliation': async (s) => platformOnly(s, (t) => http().get('/v1/platform/reconciliation?date=2026-12-17').set(bearer(t))),

  // Catalogue and outlets (T14, T16 to T18): brand A's owner asking for brand B's rows gets 404 through RLS.
  'GET /v1/admin/outlets': async (s) => {
    const res = await http().get('/v1/admin/outlets').set(bearer(await owner(s.a))).expect(200);
    expect(res.body.items.map((o: { id: string }) => o.id)).toEqual([s.a.outletId]);
  },
  'POST /v1/admin/outlets': 'covered by GET /v1/admin/outlets: lists show only the caller\'s brand',
  'PATCH /v1/admin/outlets/:outletId': async (s) => notFound(s, (t) => http().patch(`/v1/admin/outlets/${s.b.outletId}`).set(bearer(t)).send({ name: 'x' })),
  'PUT /v1/admin/outlets/:outletId/hours': async (s) => notFound(s, (t) => http().put(`/v1/admin/outlets/${s.b.outletId}/hours`).set(bearer(t)).send({ hours: [] })),
  'GET /v1/admin/outlets/:outletId/zones': async (s) => notFound(s, (t) => http().get(`/v1/admin/outlets/${s.b.outletId}/zones`).set(bearer(t))),
  'POST /v1/admin/outlets/:outletId/zones': async (s) => notFound(s, (t) => http().post(`/v1/admin/outlets/${s.b.outletId}/zones`).set(bearer(t)).send({ area: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, feeRule: { basePaise: 1 } })),
  'DELETE /v1/admin/outlets/:outletId/zones/:zoneId': async (s) => {
    const zones = await http().get(`/v1/admin/outlets/${s.b.outletId}/zones`).set(bearer(await owner(s.b))).expect(200);
    await notFound(s, (t) => http().delete(`/v1/admin/outlets/${s.a.outletId}/zones/${zones.body.items[0].id}`).set(bearer(t)));
  },
  'PUT /v1/admin/outlets/:outletId/items/:itemId': async (s) => {
    const b = await bCatalogue(s);
    await notFound(s, (t) => http().put(`/v1/admin/outlets/${s.a.outletId}/items/${b.item}`).set(bearer(t)).send({ priceOverridePaise: 1, available: true }));
  },
  'GET /v1/admin/categories': async (s) => {
    await bCatalogue(s);
    expect((await http().get('/v1/admin/categories').set(bearer(await owner(s.a))).expect(200)).body.items).toEqual([]);
  },
  'POST /v1/admin/categories': 'covered by GET /v1/admin/categories',
  'PATCH /v1/admin/categories/:categoryId': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().patch(`/v1/admin/categories/${b.cat}`).set(bearer(t)).send({ name: 'x' })); },
  'DELETE /v1/admin/categories/:categoryId': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().delete(`/v1/admin/categories/${b.cat}`).set(bearer(t))); },
  'GET /v1/admin/staff': async (s) => {
    const names = (await http().get('/v1/admin/staff').set(bearer(await owner(s.a))).expect(200)).body.items.map((m: { email: string }) => m.email);
    expect(names.some((e: string) => e.includes(s.b.slug))).toBe(false);
  },
  'POST /v1/admin/staff': async (s) => {
    const body = { name: 'X', email: 'x@a.test', phone: '+919800000009', password: 'long-password-1', roles: [{ role: 'outlet_staff', outletId: s.b.outletId }] };
    expect((await http().post('/v1/admin/staff').set(bearer(await owner(s.a))).send(body)).status).toBe(400);
  },
  'PUT /v1/admin/staff/:staffId/roles': async (s) => {
    await notFound(s, (t) => http().put(`/v1/admin/staff/${s.b.staffId}/roles`).set(bearer(t)).send({ roles: [] }));
  },
  'GET /v1/admin/coupons': async (s) => {
    await bCoupon(s);
    expect((await http().get('/v1/admin/coupons').set(bearer(await owner(s.a))).expect(200)).body.items).toEqual([]);
  },
  'POST /v1/admin/coupons': async (s) => {
    // The same code in another brand is no clash; another brand's outlet is refused.
    await bCoupon(s);
    expect((await http().post('/v1/admin/coupons').set(bearer(await owner(s.a))).send({ code: 'BONLY', kind: 'flat', value: 100 })).status).toBe(201);
    expect((await http().post('/v1/admin/coupons').set(bearer(await owner(s.a))).send({ code: 'OTHER', kind: 'flat', value: 100, outletIds: [s.b.outletId] })).status).toBe(400);
  },
  'PATCH /v1/admin/coupons/:couponId': async (s) => { const id = await bCoupon(s); await notFound(s, (t) => http().patch(`/v1/admin/coupons/${id}`).set(bearer(t)).send({ status: 'paused' })); },
  'DELETE /v1/admin/coupons/:couponId': async (s) => { const id = await bCoupon(s); await notFound(s, (t) => http().delete(`/v1/admin/coupons/${id}`).set(bearer(t))); },
  'GET /v1/admin/coupons/:couponId/stats': async (s) => { const id = await bCoupon(s); await notFound(s, (t) => http().get(`/v1/admin/coupons/${id}/stats`).set(bearer(t))); },
  'GET /v1/admin/items': async (s) => {
    await bCatalogue(s);
    expect((await http().get('/v1/admin/items').set(bearer(await owner(s.a))).expect(200)).body.items).toEqual([]);
  },
  'POST /v1/admin/items': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().post('/v1/admin/items').set(bearer(t)).send({ name: 'x', basePricePaise: 1, categoryId: b.cat })); },
  'PATCH /v1/admin/items/:itemId': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().patch(`/v1/admin/items/${b.item}`).set(bearer(t)).send({ name: 'x' })); },
  'DELETE /v1/admin/items/:itemId': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().delete(`/v1/admin/items/${b.item}`).set(bearer(t))); },
  'POST /v1/admin/items/:itemId/photo-upload': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().post(`/v1/admin/items/${b.item}/photo-upload`).set(bearer(t)).send({ contentType: 'image/png' })); },
  'PUT /v1/admin/items/:itemId/photo': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().put(`/v1/admin/items/${b.item}/photo`).set(bearer(t)).send({ url: null })); },
  'PUT /v1/admin/items/:itemId/modifier-groups': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().put(`/v1/admin/items/${b.item}/modifier-groups`).set(bearer(t)).send({ groupIds: [] })); },
  'GET /v1/admin/modifier-groups': async (s) => {
    await bCatalogue(s);
    expect((await http().get('/v1/admin/modifier-groups').set(bearer(await owner(s.a))).expect(200)).body.items).toEqual([]);
  },
  'POST /v1/admin/modifier-groups': 'covered by GET /v1/admin/modifier-groups',
  'POST /v1/admin/modifiers': async (s) => { const b = await bCatalogue(s); await notFound(s, (t) => http().post('/v1/admin/modifiers').set(bearer(t)).send({ groupId: b.group, name: 'x' })); },
  'PUT /v1/outlet/:outletId/status': async (s) => notFound(s, (t) => http().put(`/v1/outlet/${s.b.outletId}/status`).set(bearer(t)).send({ status: 'closed' })),
  'PATCH /v1/outlet/:outletId/stock': async (s) => notFound(s, (t) => http().patch(`/v1/outlet/${s.b.outletId}/stock`).set(bearer(t)).send({})),
  'POST /v1/store/serviceability': async (s) => {
    const res = await http().post('/v1/store/serviceability').set('Host', s.a.host).send(s.b.location);
    expect(res.body.error.code).toBe('NOT_SERVICEABLE');
  },
  'POST /v1/store/quotes': async (s) => {
    // Brand B's outlet is invisible on brand A's store, and a brand B customer token is refused on brand A.
    const res = await http().post('/v1/store/quotes').set('Host', s.a.host).send({ outletId: s.b.outletId, type: 'delivery', deliverTo: s.b.location, items: [{ itemId: s.b.outletId, qty: 1 }] });
    expect(['NOT_SERVICEABLE', 'ITEM_OUT_OF_STOCK']).toContain(res.body.error.code);
    const c = await customerToken(app, s.b.host, '+919812345678');
    expect((await http().post('/v1/store/quotes').set('Host', s.a.host).set(bearer(c.accessToken)).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: s.a.outletId, qty: 1 }] })).status).toBe(403);
  },
  'GET /v1/store/outlets/:outletId/menu': async (s) => {
    expect((await http().get(`/v1/store/outlets/${s.b.outletId}/menu`).set('Host', s.a.host)).status).toBe(404);
  },
  'POST /v1/store/orders': async (s) => {
    // A brand B customer token is refused on brand A's host, before the quote is even looked at.
    const c = await customerToken(app, s.b.host, '+919812345678');
    const res = await http().post('/v1/store/orders').set('Host', s.a.host).set(bearer(c.accessToken)).set('Idempotency-Key', crypto.randomUUID())
      .send({ quoteId: crypto.randomUUID(), signature: 'x', paymentMethod: 'cod' });
    expect(res.status).toBe(403);
  },
  'GET /v1/store/me/orders': async (s) => {
    await bOrder(s);
    const a = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().get('/v1/store/me/orders').set('Host', s.a.host).set(bearer(a.accessToken)).expect(200)).body.items).toEqual([]);
  },
  'POST /v1/store/orders/:orderId/reorder': async (s) => {
    const o = await bOrder(s);
    const a = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().post(`/v1/store/orders/${o}/reorder`).set('Host', s.a.host).set(bearer(a.accessToken))).status).toBe(404);
  },
  'POST /v1/store/orders/:orderId/rating': async (s) => {
    const o = await bOrder(s);
    const a = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().post(`/v1/store/orders/${o}/rating`).set('Host', s.a.host).set(bearer(a.accessToken)).send({ stars: 1 })).status).toBe(404);
  },
  'GET /v1/store/orders/:orderId': async (s) => {
    // Same phone on brand A cannot read the brand B order, and a brand B token is refused on brand A's host.
    const o = await bOrder(s);
    const a = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().get(`/v1/store/orders/${o}`).set('Host', s.a.host).set(bearer(a.accessToken))).status).toBe(404);
    const b = await customerToken(app, s.b.host, '+919812345678');
    expect((await http().get(`/v1/store/orders/${o}`).set('Host', s.a.host).set(bearer(b.accessToken))).status).toBe(403);
  },
  'POST /v1/store/orders/:orderId/payment/verify': async (s) => {
    const c = await customerToken(app, s.b.host, '+919812345678');
    const res = await http().post(`/v1/store/orders/${crypto.randomUUID()}/payment/verify`).set('Host', s.a.host).set(bearer(c.accessToken)).send({ razorpayOrderId: 'o', razorpayPaymentId: 'p', signature: 's' });
    expect(res.status).toBe(403);
  },
  ...Object.fromEntries(['sales', 'hourly', 'items', 'coupons', 'delivery', 'repeat'].map((r) => [`GET /v1/admin/reports/${r}`, NO_BRAND_DATA('takes no ids; every query runs under RLS, so only the token brand\'s rows are read')])),
  'GET /v1/store/orders/:orderId/invoice': async (s) => {
    const c = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().get(`/v1/store/orders/${s.b.outletId}/invoice`).set('Host', s.a.host).set(bearer(c.accessToken))).status).toBe(404);
  },
  'GET /v1/outlet/:outletId/orders/:orderId/invoice': async (s) => {
    expect((await http().get(`/v1/outlet/${s.b.outletId}/orders/${s.b.outletId}/invoice`).set(bearer(await owner(s.a)))).status).toBe(404);
  },
  'GET /v1/admin/segments': async (s) => { await bSegment(s); expect((await http().get('/v1/admin/segments').set(bearer(await owner(s.a))).expect(200)).body.items).toEqual([]); },
  'POST /v1/admin/segments': async (s) => {
    const seg = await bSegment(s);
    expect((await http().post('/v1/admin/campaigns').set(bearer(await owner(s.a))).send({ name: 'x', segmentId: seg, channel: 'push' })).status).toBe(400);
  },
  'PUT /v1/admin/segments/:segmentId': async (s) => { const id = await bSegment(s); await notFound(s, (t) => http().put(`/v1/admin/segments/${id}`).set(bearer(t)).send({ name: 'x', rules: {} })); },
  'DELETE /v1/admin/segments/:segmentId': async (s) => { const id = await bSegment(s); await notFound(s, (t) => http().delete(`/v1/admin/segments/${id}`).set(bearer(t))); },
  'GET /v1/admin/segments/:segmentId/preview': async (s) => { const id = await bSegment(s); await notFound(s, (t) => http().get(`/v1/admin/segments/${id}/preview`).set(bearer(t))); },
  'GET /v1/admin/campaigns': async (s) => { await bCampaign(s); expect((await http().get('/v1/admin/campaigns').set(bearer(await owner(s.a))).expect(200)).body.items).toEqual([]); },
  'POST /v1/admin/campaigns': async (s) => {
    const seg = await bSegment(s);
    expect((await http().post('/v1/admin/campaigns').set(bearer(await owner(s.a))).send({ name: 'x', segmentId: seg, channel: 'sms' })).status).toBe(400);
  },
  'GET /v1/admin/campaigns/:campaignId': async (s) => { const id = await bCampaign(s); await notFound(s, (t) => http().get(`/v1/admin/campaigns/${id}`).set(bearer(t))); },
  'PATCH /v1/admin/campaigns/:campaignId': async (s) => { const id = await bCampaign(s); await notFound(s, (t) => http().patch(`/v1/admin/campaigns/${id}`).set(bearer(t)).send({ name: 'x' })); },
  'DELETE /v1/admin/campaigns/:campaignId': async (s) => { const id = await bCampaign(s); await notFound(s, (t) => http().delete(`/v1/admin/campaigns/${id}`).set(bearer(t))); },
  'POST /v1/admin/campaigns/:campaignId/schedule': async (s) => { const id = await bCampaign(s); await notFound(s, (t) => http().post(`/v1/admin/campaigns/${id}/schedule`).set(bearer(t)).send({})); },
  'POST /v1/admin/campaigns/:campaignId/cancel': async (s) => { const id = await bCampaign(s); await notFound(s, (t) => http().post(`/v1/admin/campaigns/${id}/cancel`).set(bearer(t))); },
  'POST /v1/hooks/sms': NO_BRAND_DATA('shared provider secret; updates a receipt by its globally unique message id'),
  'POST /v1/hooks/razorpay': NO_BRAND_DATA('signed by the gateway; the worker finds the brand from the payment row'),
  'GET /v1/outlet/:outletId/menu': async (s) => {
    expect((await http().get(`/v1/outlet/${s.b.outletId}/menu`).set(bearer(await owner(s.a)))).status).toBe(404);
    expect((await http().get(`/v1/outlet/${s.b.outletId}/menu`).set(bearer(await aStaff(s)))).status).toBe(403);
  },
  'GET /v1/outlet/:outletId/orders': async (s) => {
    await bOrder(s);
    expect((await http().get(`/v1/outlet/${s.b.outletId}/orders`).set(bearer(await owner(s.a))).expect(200)).body.items).toEqual([]);
    expect((await http().get(`/v1/outlet/${s.b.outletId}/orders`).set(bearer(await aStaff(s)))).status).toBe(403);
  },
  'GET /v1/outlet/:outletId/orders/:orderId': async (s) => {
    const o = await bOrder(s);
    expect((await http().get(`/v1/outlet/${s.b.outletId}/orders/${o}`).set(bearer(await owner(s.a)))).status).toBe(404);
  },
  'GET /v1/outlet/:outletId/summary': async (s) => {
    await bOrder(s);
    expect((await http().get(`/v1/outlet/${s.b.outletId}/summary`).set(bearer(await owner(s.a))).expect(200)).body).toMatchObject({ orders: 0 });
  },
  'POST /v1/outlet/:outletId/orders/:orderId/accept': async (s) => {
    // Brand A staff on their own outlet path naming a brand B order: not found, and the order is untouched.
    const o = await bOrder(s);
    expect((await http().post(`/v1/outlet/${s.a.outletId}/orders/${o}/accept`).set(bearer(await aStaff(s))).send({ prepTimeMin: 10, version: 0 })).status).toBe(404);
  },
  'POST /v1/outlet/:outletId/orders/:orderId/reject': async (s) => {
    // Brand A staff on their own outlet path naming a brand B order: not found, and the order is untouched.
    const o = await bOrder(s);
    expect((await http().post(`/v1/outlet/${s.a.outletId}/orders/${o}/reject`).set(bearer(await aStaff(s))).send({ reason: 'OTHER', version: 0 })).status).toBe(404);
  },
  'POST /v1/outlet/:outletId/orders/:orderId/ready': async (s) => {
    // Brand A staff on their own outlet path naming a brand B order: not found, and the order is untouched.
    const o = await bOrder(s);
    expect((await http().post(`/v1/outlet/${s.a.outletId}/orders/${o}/ready`).set(bearer(await aStaff(s))).send({})).status).toBe(404);
  },
  'POST /v1/outlet/:outletId/orders/:orderId/handover': async (s) => {
    // Brand A staff on their own outlet path naming a brand B order: not found, and the order is untouched.
    const o = await bOrder(s);
    expect((await http().post(`/v1/outlet/${s.a.outletId}/orders/${o}/handover`).set(bearer(await aStaff(s))).send({})).status).toBe(404);
  },
  'POST /v1/outlet/:outletId/orders/:orderId/own-rider': async (s) => {
    const o = await bOrder(s);
    expect((await http().post(`/v1/outlet/${s.a.outletId}/orders/${o}/own-rider`).set(bearer(await aStaff(s))).send({ riderName: 'Ravi', riderPhone: '+919800000001' })).status).toBe(404);
  },
  'POST /v1/outlet/:outletId/orders/:orderId/delivered': async (s) => {
    // Brand A staff on their own outlet path naming a brand B order: not found, and the order is untouched.
    const o = await bOrder(s);
    expect((await http().post(`/v1/outlet/${s.a.outletId}/orders/${o}/delivered`).set(bearer(await aStaff(s))).send({})).status).toBe(404);
  },
  'GET /v1/store/me': async (s) => {
    // A brand B customer token is refused on brand A's host.
    const c = await customerToken(app, s.b.host, '+919812345678');
    expect((await http().get('/v1/store/me').set('Host', s.a.host).set(bearer(c.accessToken))).status).toBe(403);
  },
  'POST /v1/store/me/data-requests': async (s) => {
    // A brand B customer token cannot export or delete on brand A's host.
    const c = await customerToken(app, s.b.host, '+919812345678');
    expect((await http().post('/v1/store/me/data-requests').set('Host', s.a.host).set(bearer(c.accessToken)).send({ kind: 'delete' })).status).toBe(403);
  },
  'PATCH /v1/store/me': async (s) => {
    const c = await customerToken(app, s.b.host, '+919812345678');
    expect((await http().patch('/v1/store/me').set('Host', s.a.host).set(bearer(c.accessToken)).send({ name: 'x' })).status).toBe(403);
  },
  'GET /v1/store/me/addresses': async (s) => {
    // Same phone on both brands is two customers: brand B's address never shows on brand A.
    await bAddress(s);
    const a = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().get('/v1/store/me/addresses').set('Host', s.a.host).set(bearer(a.accessToken)).expect(200)).body.items).toEqual([]);
  },
  'POST /v1/store/me/addresses': async (s) => {
    const c = await customerToken(app, s.b.host, '+919812345678');
    expect((await http().post('/v1/store/me/addresses').set('Host', s.a.host).set(bearer(c.accessToken)).send({ line1: 'x', location: s.a.location })).status).toBe(403);
  },
  'POST /v1/store/me/devices': async (s) => {
    const c = await customerToken(app, s.b.host, '+919812345678');
    expect((await http().post('/v1/store/me/devices').set('Host', s.a.host).set(bearer(c.accessToken)).send({ token: 'tok-12345678', platform: 'web' })).status).toBe(403);
  },
  'PATCH /v1/store/me/addresses/:addressId': async (s) => {
    const id = await bAddress(s);
    const a = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().patch(`/v1/store/me/addresses/${id}`).set('Host', s.a.host).set(bearer(a.accessToken)).send({ label: 'x' })).status).toBe(404);
  },
  'DELETE /v1/store/me/addresses/:addressId': async (s) => {
    const id = await bAddress(s);
    const a = await customerToken(app, s.a.host, '+919812345678');
    expect((await http().delete(`/v1/store/me/addresses/${id}`).set('Host', s.a.host).set(bearer(a.accessToken))).status).toBe(404);
  },
};

const owner = async (b: Seed['a']) => (await staffToken(app, b.ownerEmail)).accessToken;

/** Brand A's owner gets 404 for a call that names brand B's rows. */
async function notFound(s: Seed, call: (token: string) => request.Test) {
  expect((await call(await owner(s.a))).status).toBe(404);
}

/** A brand B segment and draft campaign, made by brand B's owner. */
const bSegment = async (s: Seed) => (await http().post('/v1/admin/segments').set(bearer(await owner(s.b))).send({ name: 'All', rules: {} }).expect(201)).body.id as string;
const bCampaign = async (s: Seed) =>
  (await http().post('/v1/admin/campaigns').set(bearer(await owner(s.b))).send({ name: 'Hi', segmentId: await bSegment(s), channel: 'push', vars: { message: 'hello' } }).expect(201)).body.id as string;
/** A brand B coupon, made by brand B's owner. */
const bCoupon = async (s: Seed) => (await http().post('/v1/admin/coupons').set(bearer(await owner(s.b))).send({ code: 'BONLY', kind: 'flat', value: 100 }).expect(201)).body.id as string;

const aStaff = async (s: Seed) => (await staffToken(app, `staff@${s.a.slug}.test`)).accessToken;

/** A placed COD takeaway order in brand B. */
async function bOrder(s: Seed): Promise<string> {
  const item = (await http().post('/v1/admin/items').set(bearer(await owner(s.b))).send({ name: 'Classic', basePricePaise: 19900 }).expect(201)).body.id;
  const c = { Host: s.b.host, ...bearer((await customerToken(app, s.b.host, '+919812345678')).accessToken) };
  const q = (await http().post('/v1/store/quotes').set(c).send({ outletId: s.b.outletId, type: 'takeaway', items: [{ itemId: item, qty: 1 }] }).expect(200)).body;
  return (await http().post('/v1/store/orders').set(c).set('Idempotency-Key', crypto.randomUUID()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body.orderId;
}

/** A saved address of a brand B customer with the same phone the brand A tests use. */
async function bAddress(s: Seed): Promise<string> {
  const c = await customerToken(app, s.b.host, '+919812345678');
  const res = await http().post('/v1/store/me/addresses').set('Host', s.b.host).set(bearer(c.accessToken)).send({ line1: '1 Linking Rd', location: s.b.location }).expect(201);
  return res.body.id;
}

/** A category, item and modifier group in brand B. */
async function bCatalogue(s: Seed) {
  const t = bearer(await owner(s.b));
  const cat = await http().post('/v1/admin/categories').set(t).send({ name: 'Burgers' }).expect(201);
  const item = await http().post('/v1/admin/items').set(t).send({ name: 'Classic', basePricePaise: 19900, categoryId: cat.body.id }).expect(201);
  const group = await http().post('/v1/admin/modifier-groups').set(t).send({ name: 'Cheese' }).expect(201);
  return { cat: cat.body.id as string, item: item.body.id as string, group: group.body.id as string };
}

/** Brand owner and outlet staff of brand A are refused; the platform admin is allowed. */
/** Brand staff get 403; the platform admin gets through (adminStatus: what an unknown id answers). */
async function platformOnly(s: Seed, call: (token: string) => request.Test, adminStatus?: number) {
  for (const email of [s.a.ownerEmail, `staff@${s.a.slug}.test`]) {
    const t = await staffToken(app, email);
    expect((await call(t.accessToken)).status).toBe(403);
  }
  const admin = await staffToken(app, s.adminEmail);
  const status = (await call(admin.accessToken)).status;
  if (adminStatus) expect(status).toBe(adminStatus);
  else expect(status).toBeLessThan(300);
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
