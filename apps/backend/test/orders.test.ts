import type { INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findOrCreateCustomer } from '../src/modules/crm/crm.public.js';
import { transition } from '../src/modules/orders/orders.public.js';
import { orderEvents, orders } from '../src/modules/orders/schema.js';
import { db, platformDb, withBrand } from '../src/modules/platform/db.js';
import type { Seed } from '../src/seed.js';
import { resetData, startApp, stopApp } from './harness.js';

let app: INestApplication;
let s: Seed;
const staff = { type: 'staff' as const, id: 'staff-1' };

async function newOrder(status: 'PENDING_PAYMENT' | 'PLACED', type: 'delivery' | 'takeaway' = 'delivery') {
  return withBrand(s.a.id, async () => {
    const c = await findOrCreateCustomer('+919812345678');
    const id = uuidv7();
    await db().insert(orders).values({
      id, brandId: s.a.id, outletId: s.a.outletId, customerId: c.id, number: `T-${id.slice(-6)}`, type, status, paymentMethod: 'online',
      subtotalPaise: 10000, taxPaise: 500, totalPaise: 10500, quoteId: uuidv7(), idempotencyKey: id,
    });
    return id;
  });
}
const inA = <T>(fn: () => Promise<T>) => withBrand(s.a.id, fn);

beforeAll(async () => { app = await startApp(); });
beforeEach(async () => { s = await resetData(); });
afterAll(() => stopApp(app));

describe('order transitions', () => {
  it('moves an order, logs the event, emits to the outbox and stamps times', async () => {
    const id = await newOrder('PLACED');
    const o = await inA(() => transition(id, 'accept', staff, { prepTimeMin: 25 }));
    expect(o).toMatchObject({ status: 'ACCEPTED', version: 1, prepTimeMin: 25 });
    expect(o.acceptedAt).toBeInstanceOf(Date);
    const ev = await inA(() => db().select().from(orderEvents).where(eq(orderEvents.orderId, id)));
    expect(ev).toMatchObject([{ fromStatus: 'PLACED', toStatus: 'ACCEPTED', actorType: 'staff', actorId: 'staff-1' }]);
    const { rows } = await platformDb().execute(sql`select type from platform.outbox where aggregate_id = ${id}`);
    expect(rows).toEqual([{ type: 'order.accepted' }]);
  });

  it('is idempotent when repeated and refuses invalid moves', async () => {
    const id = await newOrder('PLACED');
    await inA(() => transition(id, 'accept', staff));
    expect((await inA(() => transition(id, 'accept', staff))).version).toBe(1);
    await expect(inA(() => transition(id, 'collected', staff))).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    await expect(inA(() => transition(id, 'customerCancel', { type: 'customer' }))).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    await expect(inA(() => transition(id, 'markReady', staff, { expectedVersion: 0 }))).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect((await inA(() => transition(id, 'markReady', staff, { expectedVersion: 1 }))).status).toBe('READY');
  });

  it('lets exactly one of two racing actors win', async () => {
    const id = await newOrder('PLACED');
    const results = await Promise.allSettled([
      inA(() => transition(id, 'accept', staff)),
      inA(() => transition(id, 'reject', { type: 'system' }, { reason: 'NOT_ACCEPTED' })),
    ]);
    const won = results.filter((r) => r.status === 'fulfilled');
    expect(won).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: expect.stringMatching(/VERSION_CONFLICT|INVALID_TRANSITION/) } });
    const ev = await inA(() => db().select().from(orderEvents).where(eq(orderEvents.orderId, id)));
    expect(ev).toHaveLength(1);
  });

  it('records the cancel reason and who cancelled', async () => {
    const id = await newOrder('PENDING_PAYMENT');
    const o = await inA(() => transition(id, 'expirePayment', { type: 'system' }, { reason: 'PAYMENT_TIMEOUT' }));
    expect(o).toMatchObject({ status: 'CANCELLED', cancelReason: 'PAYMENT_TIMEOUT', cancelledBy: 'system' });
  });

  it('cannot see or move another brand\'s order', async () => {
    const id = await newOrder('PLACED');
    await expect(withBrand(s.b.id, () => transition(id, 'accept', staff))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
