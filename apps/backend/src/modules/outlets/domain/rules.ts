import type { FeeRule } from '@airtribe/contracts';

/** Pure outlet rules (LLD 5.3, 5.6): no I/O, unit tested. */

export type Hours = { weekday: number; opens: string; closes: string };

const IST_OFFSET_MIN = 330;
const minutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h! * 60 + m!; };

/** Whether `at` falls in the outlet's hours, read in IST. closes <= opens runs past midnight into the next day. */
export function isOpenAt(hours: Hours[], at: Date): boolean {
  const ist = new Date(at.getTime() + IST_OFFSET_MIN * 60_000);
  const day = ist.getUTCDay();
  const now = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return hours.some((h) => {
    const o = minutes(h.opens);
    const c = minutes(h.closes);
    if (c > o) return h.weekday === day && now >= o && now < c;
    // Overnight slot: the opening day's evening, or the next day's early hours.
    return (h.weekday === day && now >= o) || ((h.weekday + 1) % 7 === day && now < c);
  });
}

/** Status as customers see it: manual status first, paused expires on its own, then the hours. */
export function effectiveStatus(o: { status: 'open' | 'paused' | 'closed'; pausedUntil: Date | null }, hours: Hours[], at: Date): 'open' | 'paused' | 'closed' {
  if (o.status === 'closed') return 'closed';
  if (o.status === 'paused' && (!o.pausedUntil || o.pausedUntil > at)) return 'paused';
  return isOpenAt(hours, at) ? 'open' : 'closed';
}

/** base + per_km × max(0, km − included_km), rounded to whole paise; free when the subtotal is at or above free_above. */
export function deliveryFee(rule: FeeRule, km: number, subtotalPaise: number): number {
  if (rule.freeAbovePaise !== null && subtotalPaise >= rule.freeAbovePaise) return 0;
  return Math.round(rule.basePaise + rule.perKmPaise * Math.max(0, km - rule.includedKm));
}

/** Rough ETA for display: prep time plus 4 minutes a km plus 5 minutes for pickup. */
export const etaMin = (prepMin: number, km: number) => Math.round(prepMin + 5 + km * 4);
