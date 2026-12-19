import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FakePayments, paymentProvider } from '../src/modules/payments/payments.public.js';
import { reconcile, scheduleReconcile } from '../src/modules/payments/reconcile.js';
import { platformDb } from '../src/modules/platform/db.js';
import type { Seed } from '../src/seed.js';
import { resetData, staffToken, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
const exec = (q: ReturnType<typeof sql>) => platformDb().execute(q);
const fake = () => paymentProvider() as FakePayments;

/** A paid online order with a captured payment. */
async function paid(providerPaymentId: string, amount: number, capturedAt: string) {
  const orderId = uuidv7();
  await exec(sql`insert into orders.orders (id, brand_id, outlet_id, customer_id, number, type, status, payment_method, subtotal_paise, tax_paise, total_paise, quote_id, idempotency_key)
    values (${orderId}, ${s.b.id}, ${s.b.outletId}, ${uuidv7()}, ${`BB-${orderId.slice(-6)}`}, 'takeaway', 'COMPLETED', 'online', ${amount}, 0, ${amount}, ${uuidv4()}, ${uuidv4()})`);
  const id = uuidv7();
  await exec(sql`insert into payments.payments (id, brand_id, order_id, provider_order_id, provider_payment_id, amount_paise, status, captured_at)
    values (${id}, ${s.b.id}, ${orderId}, ${`order_${id}`}, ${providerPaymentId}, ${amount}, 'captured', ${capturedAt})`);
  return id;
}

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => { s = await resetData(); fake().settlements.clear(); });
afterAll(() => stopApp(app));

describe('settlement reconciliation', () => {
  it('matches settled lines, flags the rest and lists captured payments not yet settled', async () => {
    const ok = await paid('pay_ok', 50_000, '2026-12-15T10:00:00Z');
    await paid('pay_short', 30_000, '2026-12-15T11:00:00Z');
    const late = await paid('pay_late', 20_000, '2026-12-14T09:00:00Z');
    await paid('pay_recent', 10_000, '2026-12-17T20:00:00Z'); // too new to expect a settlement on the 17th
    fake().settlements.set('2026-12-17', [
      { kind: 'payment', providerEntityId: 'pay_ok', amountPaise: 50_000, feePaise: 1_000, providerSettlementId: 'setl_1' },
      { kind: 'payment', providerEntityId: 'pay_short', amountPaise: 29_000, feePaise: 600, providerSettlementId: 'setl_1' },
      { kind: 'payment', providerEntityId: 'pay_ghost', amountPaise: 5_000, feePaise: 100, providerSettlementId: 'setl_1' },
    ]);
    expect(await reconcile('2026-12-17')).toBe(3);
    expect(await reconcile('2026-12-17')).toBe(3); // a re-run updates the same rows

    const { rows: [l] } = await exec(sql`select brand_id, payment_id, matched from payments.settlement_lines where provider_entity_id = 'pay_ok'`);
    expect(l).toEqual({ brand_id: s.b.id, payment_id: ok, matched: true });

    const admin = (await staffToken(app, s.adminEmail)).accessToken;
    const r = (await request(app.getHttpServer()).get('/v1/platform/reconciliation?date=2026-12-17').set('Authorization', `Bearer ${admin}`).expect(200)).body;
    expect(r).toMatchObject({ date: '2026-12-17', lines: 3, matched: 1, settledPaise: 84_000, feePaise: 1_700 });
    expect(r.mismatches).toEqual([
      { kind: 'payment', providerEntityId: 'pay_ghost', amountPaise: 5_000, reason: 'unknown', brandName: null },
      { kind: 'payment', providerEntityId: 'pay_short', amountPaise: 29_000, reason: 'amount', brandName: 'Burger Barn' },
    ]);
    expect(r.unsettled).toEqual([expect.objectContaining({ paymentId: late, brandName: 'Burger Barn', amountPaise: 20_000 })]);

    const owner = (await staffToken(app, s.b.ownerEmail)).accessToken;
    await request(app.getHttpServer()).get('/v1/platform/reconciliation?date=2026-12-17').set('Authorization', `Bearer ${owner}`).expect(403);
    await request(app.getHttpServer()).get('/v1/platform/reconciliation?date=yesterday').set('Authorization', `Bearer ${admin}`).expect(400);
  });

  it('queues yesterday once it is 06:00 IST', async () => {
    await scheduleReconcile(new Date('2026-12-18T00:29:00Z')); // 05:59 IST
    await scheduleReconcile(new Date('2026-12-18T00:30:00Z')); // 06:00 IST
    await scheduleReconcile(new Date('2026-12-18T09:00:00Z'));
    const { rows } = await exec(sql`select id, payload from platform.jobs where handler = 'payments.reconcile'`);
    expect(rows).toEqual([{ id: 'reconcile:2026-12-17', payload: { date: '2026-12-17' } }]);
  });
});
