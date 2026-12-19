import type { Schemas } from '@airtribe/api-client';

export type Order = Schemas['ConsoleOrder'];
export type Action = 'accept' | 'reject' | 'ready' | 'handover';
export const PREP_TIMES = [10, 15, 20, 30, 45];
export const REJECT_REASONS: Record<Schemas['RejectRequest']['reason'], string> = {
  ITEM_UNAVAILABLE: 'Item unavailable', KITCHEN_BUSY: 'Kitchen too busy', CLOSING_SOON: 'Closing soon', CANNOT_DELIVER: 'Cannot deliver there', OTHER: 'Other',
};

/** Buttons the kitchen gets for an order. 3PL pickup and delivery are recorded by the partner, not here. */
export function actionsFor(o: Pick<Order, 'status' | 'type'>): Action[] {
  if (o.status === 'PLACED') return ['accept', 'reject'];
  if (o.status === 'ACCEPTED' || o.status === 'RIDER_ASSIGNED') return ['ready'];
  if (o.status === 'READY' && o.type === 'takeaway') return ['handover'];
  return [];
}

/** "Out of stock today" lasts until 4 AM IST tomorrow, after which reads treat the item as back in stock. */
export function endOfServiceDay(now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  const fourAm = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 4) - 5.5 * 3_600_000;
  return new Date(fourAm > now.getTime() ? fourAm : fourAm + 86_400_000).toISOString();
}

export const minutesAgo = (iso: string, now = Date.now()) => Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
