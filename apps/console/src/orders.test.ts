import { expect, it } from 'vitest';
import { actionsFor, endOfServiceDay } from './orders.js';

it('offers the right buttons per status', () => {
  expect(actionsFor({ status: 'PLACED', type: 'delivery' })).toEqual(['accept', 'reject']);
  expect(actionsFor({ status: 'RIDER_ASSIGNED', type: 'delivery' })).toEqual(['ready']);
  expect(actionsFor({ status: 'READY', type: 'takeaway' })).toEqual(['handover']);
  expect(actionsFor({ status: 'READY', type: 'delivery' })).toEqual([]);
});

it('ends the service day at 4 AM IST', () => {
  expect(endOfServiceDay(new Date('2026-12-19T15:00:00Z'))).toBe('2026-12-19T22:30:00.000Z'); // 20:30 IST -> 04:00 IST next day
  expect(endOfServiceDay(new Date('2026-12-19T21:00:00Z'))).toBe('2026-12-19T22:30:00.000Z'); // 02:30 IST -> 04:00 IST same night
});
