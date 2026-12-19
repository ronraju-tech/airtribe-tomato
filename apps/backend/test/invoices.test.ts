import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { financialYear, issueInvoice } from '../src/modules/orders/invoices.js';
import { transition } from '../src/modules/orders/orders.public.js';
import { platformDb, withBrand } from '../src/modules/platform/db.js';
import { relayOutbox, runDueJobs } from '../src/modules/platform/jobs.js';
import type { Seed } from '../src/seed.js';
import { customerToken, resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
let owner: string;
let token: string;
let thali: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set('Host', s.a.host).set('Authorization', `Bearer ${token}`);
const settle = async () => { for (let i = 0; i < 3; i++) { await relayOutbox(); await runDueJobs(); } };
const pdf = (r: request.Test) => r.buffer(true).parse((res, cb) => { const b: Buffer[] = []; res.on('data', (c: Buffer) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); });

async function collectedOrder() {
  const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: thali, qty: 2 }] }).expect(200)).body;
  const id = (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body.orderId as string;
  for (const a of ['accept', 'markReady', 'collected'] as const) await withBrand(s.a.id, () => transition(id, a, { type: 'staff' }, { prepTimeMin: 10 }));
  return { id, total: q.totalPaise as number };
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => {
  s = await resetData();
  owner = (await staffToken(app, s.a.ownerEmail)).accessToken;
  thali = (await http().post('/v1/admin/items').set('Authorization', `Bearer ${owner}`).send({ name: 'Thali', basePricePaise: 19900, taxRateBp: 500 }).expect(201)).body.id;
  token = (await customerToken(app, s.a.host, '+919812345678')).accessToken;
});
afterAll(() => stopApp(app));

describe('financial year', () => {
  it('turns over on 1 April IST', () => {
    expect(financialYear(new Date('2027-03-31T18:29:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T18:30:00Z'))).toBe('2027-28');
    expect(financialYear(new Date('2026-12-19T00:00:00Z'))).toBe('2026-27');
  });
});

describe('invoices', () => {
  it('issues one numbered invoice per completed order and serves it as a PDF', async () => {
    await as(http().get(`/v1/store/orders/${(await collectedOrder()).id}/invoice`)).expect(404); // not issued until the worker runs
    await settle();
    const second = await collectedOrder();
    await settle();

    const { rows } = await platformDb().execute(sql`select number, seq, snapshot from orders.invoices order by seq`);
    expect(rows.map((r) => r.number)).toEqual([`INV/${financialYear(new Date()).replace('-', '').slice(2)}/000001`, `INV/${financialYear(new Date()).replace('-', '').slice(2)}/000002`]);
    expect(rows[1]!.snapshot).toMatchObject({ outlet: { gstin: '29ABCDE1234F1Z5' }, totalPaise: second.total, lines: [{ name: 'Thali', qty: 2, taxRateBp: 500 }] });

    // Re-issuing (for example on a later COMPLETED event) keeps the same number.
    const again = await withBrand(s.a.id, () => issueInvoice(second.id));
    expect(again!.seq).toBe(2);

    const res = await pdf(as(http().get(`/v1/store/orders/${second.id}/invoice`))).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const doc = await PDFDocument.load(res.body as Buffer);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toMatch(/^Tax invoice INV\//);

    await pdf(http().get(`/v1/outlet/${s.a.outletId}/orders/${second.id}/invoice`).set('Authorization', `Bearer ${owner}`)).expect(200);
    const other = (await customerToken(app, s.a.host, '+919812345679')).accessToken;
    await http().get(`/v1/store/orders/${second.id}/invoice`).set('Host', s.a.host).set('Authorization', `Bearer ${other}`).expect(404);
  });

  it('does not invoice a cancelled order', async () => {
    const q = (await as(http().post('/v1/store/quotes')).send({ outletId: s.a.outletId, type: 'takeaway', items: [{ itemId: thali, qty: 1 }] }).expect(200)).body;
    const id = (await as(http().post('/v1/store/orders')).set('Idempotency-Key', uuidv4()).send({ quoteId: q.quoteId, signature: q.signature, paymentMethod: 'cod' }).expect(201)).body.orderId;
    expect(await withBrand(s.a.id, () => issueInvoice(id))).toBeNull();
  });
});
