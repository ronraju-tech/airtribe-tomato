import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platformDb } from '../src/modules/platform/db.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
const http = () => request(app.getHttpServer());
const as = (r: request.Test, t: string) => r.set('Host', s.a.host).set('Authorization', `Bearer ${t}`);
const exec = (q: ReturnType<typeof sql>) => platformDb().execute(q);
const PHONE = '+919812345678';

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => { s = await resetData(); });
afterAll(() => stopApp(app));

describe('DPDP data requests', () => {
  it('exports profile, addresses and orders, then deletes by anonymising and signing out', async () => {
    const session = await customerToken(app, s.a.host, PHONE);
    const t = session.accessToken;
    const id = session.customer.id;
    await as(http().patch('/v1/store/me'), t).send({ name: 'Asha', email: 'asha@example.com', marketingConsent: true }).expect(200);
    await as(http().post('/v1/store/me/addresses'), t).send({ line1: '12 MG Road', pincode: '560001', location: s.a.location }).expect(201);
    await as(http().post('/v1/store/me/devices'), t).send({ token: 'device-1', platform: 'android' }).expect(204);
    const orderId = uuidv7();
    await exec(sql`insert into orders.orders (id, brand_id, outlet_id, customer_id, number, type, status, payment_method, subtotal_paise, tax_paise, total_paise, quote_id, idempotency_key)
      values (${orderId}, ${s.a.id}, ${s.a.outletId}, ${id}, 'SP-1', 'takeaway', 'COMPLETED', 'cod', 25000, 0, 25000, ${uuidv4()}, ${uuidv4()})`);
    await exec(sql`insert into orders.order_items (id, brand_id, order_id, item_id, name, unit_price_paise, qty, tax_rate_bp, line_total_paise)
      values (${uuidv7()}, ${s.a.id}, ${orderId}, ${uuidv7()}, 'Masala Dosa', 12500, 2, 500, 25000)`);

    const ex = (await as(http().post('/v1/store/me/data-requests'), t).send({ kind: 'export' }).expect(200)).body;
    expect(ex.kind).toBe('export');
    expect(ex.export.profile).toMatchObject({ id, phone: PHONE, name: 'Asha', email: 'asha@example.com', marketingConsent: true });
    expect(ex.export.addresses).toEqual([expect.objectContaining({ line1: '12 MG Road' })]);
    expect(ex.export.orders).toEqual([expect.objectContaining({ id: orderId, number: 'SP-1', totalPaise: 25000, items: [{ name: 'Masala Dosa', qty: 2, lineTotalPaise: 25000 }] })]);

    expect((await as(http().post('/v1/store/me/data-requests'), t).send({ kind: 'delete' }).expect(200)).body).toEqual({ kind: 'delete', export: null });
    const { rows: [c] } = await exec(sql`select phone, name, email, marketing_consent, deleted_at is not null as deleted from crm.customers where id = ${id}`);
    expect(c).toMatchObject({ name: null, email: null, marketing_consent: false, deleted: true });
    expect(String(c!.phone)).toMatch(/^deleted:[0-9a-f]{64}$/);
    expect((await exec(sql`select 1 from crm.addresses where customer_id = ${id}`)).rows).toEqual([]);
    expect((await exec(sql`select 1 from crm.device_tokens where customer_id = ${id}`)).rows).toEqual([]);
    expect((await exec(sql`select total_paise from orders.orders where id = ${orderId}`)).rows).toEqual([{ total_paise: '25000' }]); // kept for tax
    await http().post('/v1/auth/refresh').set('Host', s.a.host).send({ refreshToken: session.refreshToken }).expect(401);
    await as(http().post('/v1/store/me/data-requests'), t).send({ kind: 'export' }).expect(404);
    const { rows: audits } = await exec(sql`select action from audit.audit_log where target_id = ${id} order by id`);
    expect(audits.map((a) => a.action)).toEqual(['customer.data_export', 'customer.data_delete']);

    // The same phone starts over as a new, empty account.
    const again = await customerToken(app, s.a.host, PHONE);
    expect(again.customer.id).not.toBe(id);
    const fresh = (await as(http().post('/v1/store/me/data-requests'), again.accessToken).send({ kind: 'export' }).expect(200)).body.export;
    expect(fresh).toMatchObject({ addresses: [], orders: [] });
  });

  it('refuses an unknown kind', async () => {
    const t = (await customerToken(app, s.a.host, PHONE)).accessToken;
    await as(http().post('/v1/store/me/data-requests'), t).send({ kind: 'sell' }).expect(400);
  });
});
