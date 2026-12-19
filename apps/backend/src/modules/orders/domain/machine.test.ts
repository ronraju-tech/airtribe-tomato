import { describe, expect, it } from 'vitest';
import { refusal, RULES, STATUSES, TERMINAL, type OrderAction, type OrderStatus } from './machine.js';

const d = (status: OrderStatus) => ({ status, type: 'delivery' as const });
const t = (status: OrderStatus) => ({ status, type: 'takeaway' as const });

describe('order state machine', () => {
  it('walks the delivery happy path', () => {
    const steps: [OrderAction, OrderStatus, 'gateway' | 'staff' | 'partner'][] = [
      ['markPaid', 'PENDING_PAYMENT', 'gateway'], ['accept', 'PLACED', 'staff'], ['riderAssigned', 'ACCEPTED', 'partner'],
      ['markReady', 'RIDER_ASSIGNED', 'staff'], ['pickedUp', 'READY', 'partner'], ['delivered', 'PICKED_UP', 'partner'],
    ];
    for (const [a, from, actor] of steps) expect(refusal(a, d(from), actor), a).toBeNull();
  });

  it('walks the takeaway path and keeps delivery-only steps off it', () => {
    expect(refusal('markReady', t('ACCEPTED'), 'staff')).toBeNull();
    expect(refusal('collected', t('READY'), 'staff')).toBeNull();
    expect(refusal('pickedUp', t('READY'), 'partner')).toMatch(/delivery/);
    expect(refusal('collected', d('READY'), 'staff')).toMatch(/takeaway/);
  });

  it('lets pickup skip READY but never moves READY back to RIDER_ASSIGNED', () => {
    expect(refusal('pickedUp', d('ACCEPTED'), 'partner')).toBeNull();
    expect(refusal('riderAssigned', d('READY'), 'partner')).toMatch(/READY/);
  });

  it('limits cancels by actor and state', () => {
    expect(refusal('customerCancel', d('PLACED'), 'customer')).toBeNull();
    expect(refusal('customerCancel', d('ACCEPTED'), 'customer')).toMatch(/ACCEPTED/);
    expect(refusal('adminCancel', d('ACCEPTED'), 'customer')).toMatch(/customer cannot/);
    expect(refusal('adminCancel', d('ACCEPTED'), 'staff')).toMatch(/reason/);
    expect(refusal('adminCancel', d('ACCEPTED'), 'staff', 'Kitchen fire')).toBeNull();
    expect(refusal('reject', d('PLACED'), 'system', 'NOT_ACCEPTED')).toBeNull();
  });

  it('has no way out of a terminal state', () => {
    for (const s of TERMINAL) for (const r of Object.values(RULES)) expect((r.from as OrderStatus[]).includes(s)).toBe(false);
  });

  it('reaches every status', () => {
    const reached = new Set<string>(['PENDING_PAYMENT', ...Object.values(RULES).map((r) => r.to)]);
    expect(STATUSES.filter((s) => !reached.has(s))).toEqual([]);
  });
});
