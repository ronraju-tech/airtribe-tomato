/** Order state machine (LLD 5.1). Pure: which action may move which status where, and what it announces. */

export const STATUSES = ['PENDING_PAYMENT', 'PLACED', 'ACCEPTED', 'RIDER_ASSIGNED', 'READY', 'PICKED_UP', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED'] as const;
export type OrderStatus = (typeof STATUSES)[number];
export type OrderType = 'delivery' | 'takeaway';
export type ActorType = 'customer' | 'staff' | 'system' | 'partner' | 'gateway';

type Rule = { from: OrderStatus[]; to: OrderStatus; type?: OrderType; actors: ActorType[]; event: string | null; reasonRequired?: boolean };

const KITCHEN: OrderStatus[] = ['ACCEPTED', 'RIDER_ASSIGNED', 'READY'];

export const RULES = {
  markPaid: { from: ['PENDING_PAYMENT'], to: 'PLACED', actors: ['gateway', 'system'], event: 'order.placed' },
  expirePayment: { from: ['PENDING_PAYMENT'], to: 'CANCELLED', actors: ['system'], event: 'order.cancelled' },
  customerCancel: { from: ['PENDING_PAYMENT', 'PLACED'], to: 'CANCELLED', actors: ['customer'], event: 'order.cancelled' },
  accept: { from: ['PLACED'], to: 'ACCEPTED', actors: ['staff'], event: 'order.accepted' },
  reject: { from: ['PLACED'], to: 'REJECTED', actors: ['staff', 'system'], event: 'order.rejected', reasonRequired: true },
  // Only from ACCEPTED, so a kitchen that marked READY early is not moved back.
  riderAssigned: { from: ['ACCEPTED'], to: 'RIDER_ASSIGNED', type: 'delivery', actors: ['partner', 'system'], event: 'order.rider_assigned' },
  markReady: { from: ['ACCEPTED', 'RIDER_ASSIGNED'], to: 'READY', actors: ['staff'], event: 'order.ready' },
  // From any kitchen state: riders sometimes leave before staff press Ready.
  pickedUp: { from: KITCHEN, to: 'PICKED_UP', type: 'delivery', actors: ['partner', 'staff'], event: 'order.picked_up' },
  delivered: { from: ['PICKED_UP'], to: 'DELIVERED', type: 'delivery', actors: ['partner', 'staff'], event: 'order.delivered' },
  collected: { from: ['READY'], to: 'COMPLETED', type: 'takeaway', actors: ['staff'], event: 'order.completed' },
  adminCancel: { from: KITCHEN, to: 'CANCELLED', actors: ['staff'], event: 'order.cancelled', reasonRequired: true },
} satisfies Record<string, Rule>;
export type OrderAction = keyof typeof RULES;

export const TERMINAL: OrderStatus[] = ['DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED'];

/** Why this action can't apply to an order in this state, or null if it can. */
export function refusal(action: OrderAction, order: { status: OrderStatus; type: OrderType }, actor: ActorType, reason?: string | null): string | null {
  const r: Rule = RULES[action];
  if (!r.actors.includes(actor)) return `${actor} cannot ${action}`;
  if (r.type && r.type !== order.type) return `${action} is only for ${r.type} orders`;
  if (r.reasonRequired && !reason?.trim()) return `${action} needs a reason`;
  if (!r.from.includes(order.status)) return `Cannot ${action} an order that is ${order.status}`;
  return null;
}
