import type { Schemas } from '@airtribe/api-client';

export type Order = Schemas['ConsoleOrder'];
export type Action = 'accept' | 'reject' | 'ready' | 'handover' | 'delivered' | 'own-rider';
export const PREP_TIMES = [10, 15, 20, 30, 45];
export const REJECT_REASONS: Record<Schemas['RejectRequest']['reason'], string> = {
  ITEM_UNAVAILABLE: 'Item unavailable', KITCHEN_BUSY: 'Kitchen too busy', CLOSING_SOON: 'Closing soon', CANNOT_DELIVER: 'Cannot deliver there', OTHER: 'Other',
};
const KITCHEN = ['ACCEPTED', 'RIDER_ASSIGNED', 'READY'];

/** Buttons the kitchen gets for an order. With a 3PL rider the partner records pickup and delivery, so staff can only switch to their own rider. */
export function actionsFor(o: Pick<Order, 'status' | 'type' | 'ownRider'>): Action[] {
  if (o.status === 'PLACED') return ['accept', 'reject'];
  const a: Action[] = [];
  if (o.status === 'ACCEPTED' || o.status === 'RIDER_ASSIGNED') a.push('ready');
  if (o.type === 'takeaway') return o.status === 'READY' ? ['handover'] : a;
  if (KITCHEN.includes(o.status)) a.push(o.ownRider ? 'handover' : 'own-rider');
  if (o.status === 'PICKED_UP' && o.ownRider) a.push('delivered');
  return a;
}

/** No partner took the order: the console's red banner (LLD 5.4). */
export const needsOwnRider = (o: Pick<Order, 'status' | 'type' | 'ownRider' | 'delivery'>) =>
  o.type === 'delivery' && !o.ownRider && KITCHEN.includes(o.status) && !!o.delivery && ['cancelled', 'failed'].includes(o.delivery.status);

/** "Out of stock today" lasts until 4 AM IST tomorrow, after which reads treat the item as back in stock. */
export function endOfServiceDay(now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  const fourAm = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 4) - 5.5 * 3_600_000;
  return new Date(fourAm > now.getTime() ? fourAm : fourAm + 86_400_000).toISOString();
}

export const minutesAgo = (iso: string, now = Date.now()) => Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));

export type Link = 'live' | 'polling' | 'offline';
/**
 * How fresh the inbox is (T54). Offline: the device has no network or the last refresh failed. Polling: REST works
 * but the realtime socket is down, so new orders show up within the poll interval instead of at once.
 */
export function linkState(i: { online: boolean; socket: boolean; lastLoadFailed: boolean }): Link {
  if (!i.online || i.lastLoadFailed) return 'offline';
  return i.socket ? 'live' : 'polling';
}

/** The inbox is kept per outlet so a reload without network still shows the last known orders. */
export const cacheKey = (outletId: string) => `airtribe.console.orders.${outletId}`;
export function readCache(outletId: string): { orders: Order[]; at: string } | null {
  try { return JSON.parse(localStorage.getItem(cacheKey(outletId)) ?? 'null') as { orders: Order[]; at: string } | null; } catch { return null; }
}
export function writeCache(outletId: string, orders: Order[], at = new Date().toISOString()) {
  try { localStorage.setItem(cacheKey(outletId), JSON.stringify({ orders, at })); } catch { /* storage full or blocked: the cache is a nicety */ }
}
