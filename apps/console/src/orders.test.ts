import { expect, it } from 'vitest';
import { actionsFor, endOfServiceDay, linkState, needsOwnRider } from './orders.js';

it('offers the right buttons per status', () => {
  const d = { type: 'delivery' as const, ownRider: false };
  expect(actionsFor({ ...d, status: 'PLACED' })).toEqual(['accept', 'reject']);
  expect(actionsFor({ ...d, status: 'RIDER_ASSIGNED' })).toEqual(['ready', 'own-rider']);
  expect(actionsFor({ type: 'takeaway', ownRider: false, status: 'READY' })).toEqual(['handover']);
  expect(actionsFor({ ...d, status: 'READY' })).toEqual(['own-rider']);
  expect(actionsFor({ ...d, status: 'PICKED_UP' })).toEqual([]);
  expect(actionsFor({ ...d, ownRider: true, status: 'READY' })).toEqual(['handover']);
  expect(actionsFor({ ...d, ownRider: true, status: 'PICKED_UP' })).toEqual(['delivered']);
});

it('raises the own-rider banner only when the partner job is lost', () => {
  const o = { type: 'delivery' as const, ownRider: false, status: 'ACCEPTED' };
  const job = (status: string) => ({ partner: 'fake', status, riderName: null, riderPhoneMasked: null, trackingUrl: null, etaDropAt: null, location: null });
  expect(needsOwnRider({ ...o, delivery: job('cancelled') })).toBe(true);
  expect(needsOwnRider({ ...o, delivery: job('requested') })).toBe(false);
  expect(needsOwnRider({ ...o, delivery: null })).toBe(false);
});

it('ends the service day at 4 AM IST', () => {
  expect(endOfServiceDay(new Date('2026-12-19T15:00:00Z'))).toBe('2026-12-19T22:30:00.000Z'); // 20:30 IST -> 04:00 IST next day
  expect(endOfServiceDay(new Date('2026-12-19T21:00:00Z'))).toBe('2026-12-19T22:30:00.000Z'); // 02:30 IST -> 04:00 IST same night
});

it('says how fresh the inbox is', () => {
  expect(linkState({ online: true, socket: true, lastLoadFailed: false })).toBe('live');
  expect(linkState({ online: true, socket: false, lastLoadFailed: false })).toBe('polling');
  expect(linkState({ online: true, socket: true, lastLoadFailed: true })).toBe('offline');
  expect(linkState({ online: false, socket: true, lastLoadFailed: false })).toBe('offline');
});
