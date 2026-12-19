import { describe, expect, it } from 'vitest';
import { deliveryFee, effectiveStatus, isOpenAt } from './rules.js';

// IST = UTC+5:30. 2026-12-21 is a Monday (weekday 1).
const ist = (iso: string) => new Date(`${iso}+05:30`);

describe('isOpenAt', () => {
  const lunch = [{ weekday: 1, opens: '11:00', closes: '15:00' }];
  it('uses IST and treats closing time as exclusive', () => {
    expect(isOpenAt(lunch, ist('2026-12-21T11:00:00'))).toBe(true);
    expect(isOpenAt(lunch, ist('2026-12-21T14:59:00'))).toBe(true);
    expect(isOpenAt(lunch, ist('2026-12-21T15:00:00'))).toBe(false);
    expect(isOpenAt(lunch, ist('2026-12-22T12:00:00'))).toBe(false);
  });
  it('handles a slot past midnight', () => {
    const late = [{ weekday: 1, opens: '19:00', closes: '02:00' }];
    expect(isOpenAt(late, ist('2026-12-21T23:30:00'))).toBe(true);
    expect(isOpenAt(late, ist('2026-12-22T01:59:00'))).toBe(true); // Tuesday early hours
    expect(isOpenAt(late, ist('2026-12-22T02:00:00'))).toBe(false);
    expect(isOpenAt(late, ist('2026-12-21T01:00:00'))).toBe(false); // Monday early hours belong to Sunday
  });
  it('wraps Saturday night into Sunday', () => {
    expect(isOpenAt([{ weekday: 6, opens: '20:00', closes: '01:00' }], ist('2026-12-27T00:30:00'))).toBe(true);
  });
});

describe('effectiveStatus', () => {
  const hours = [{ weekday: 1, opens: '00:00', closes: '23:59' }];
  const at = ist('2026-12-21T12:00:00');
  it('closed wins, pause expires, then hours', () => {
    expect(effectiveStatus({ status: 'closed', pausedUntil: null }, hours, at)).toBe('closed');
    expect(effectiveStatus({ status: 'paused', pausedUntil: new Date(at.getTime() + 60_000) }, hours, at)).toBe('paused');
    expect(effectiveStatus({ status: 'paused', pausedUntil: new Date(at.getTime() - 60_000) }, hours, at)).toBe('open');
    expect(effectiveStatus({ status: 'open', pausedUntil: null }, [], at)).toBe('closed');
  });
});

describe('deliveryFee', () => {
  const rule = { basePaise: 2000, perKmPaise: 800, includedKm: 2, freeAbovePaise: 50000 };
  it('charges per km beyond the included distance', () => {
    expect(deliveryFee(rule, 1.5, 10000)).toBe(2000);
    expect(deliveryFee(rule, 4.25, 10000)).toBe(3800);
  });
  it('is free at or above the threshold', () => {
    expect(deliveryFee(rule, 6, 50000)).toBe(0);
    expect(deliveryFee({ ...rule, freeAbovePaise: null }, 2, 999999)).toBe(2000);
  });
});

describe('geohash and distance', async () => {
  const { geohash, haversineKm } = await import('../maps.js');
  it('matches the reference geohash', () => {
    expect(geohash(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
  });
  it('measures Bengaluru MG Road to Indiranagar at about 3.5 km', () => {
    const km = haversineKm({ lat: 12.9756, lng: 77.6066 }, { lat: 12.9784, lng: 77.6408 });
    expect(km).toBeGreaterThan(3.4);
    expect(km).toBeLessThan(3.8);
  });
});
