import { customerTokens, dropTokens, getCustomer } from '../crm/crm.public.js';
import { deliveryFor, orderOwner } from '../orders/orders.public.js';
import { getOutlet } from '../outlets/outlets.public.js';
import { logger, subscribe, withBrand } from '../platform/platform.public.js';
import { calls } from './instances.js';
import { render, sendPush, sendSms, template } from './templates.js';

/** Which message each event sends (LLD 6.3). sms 'fallback' only goes out when the customer has no push token. */
type Rule = { key: string; to: 'customer' | 'outlet'; push?: boolean; sms?: 'always' | 'fallback'; call?: boolean };
const RULES: Record<string, Rule> = {
  'order.placed': { key: 'order_confirmed', to: 'customer', push: true, sms: 'fallback' },
  'order.accepted': { key: 'order_accepted', to: 'customer', push: true },
  'delivery.assigned': { key: 'rider_assigned', to: 'customer', push: true },
  'order.picked_up': { key: 'order_picked_up', to: 'customer', push: true, sms: 'always' },
  'order.delivered': { key: 'order_delivered', to: 'customer', push: true },
  'order.rejected': { key: 'order_rejected', to: 'customer', push: true, sms: 'always' },
  'order.cancelled': { key: 'order_rejected', to: 'customer', push: true, sms: 'always' },
  'refund.processed': { key: 'refund_processed', to: 'customer', sms: 'always' },
  'order.rate_request': { key: 'rate_order', to: 'customer', push: true },
  'order.accept_alert': { key: 'outlet_missed_order', to: 'outlet', sms: 'always', call: true },
  'delivery.exhausted': { key: 'delivery_exhausted', to: 'outlet', sms: 'always' },
};
export async function notify(brandId: string, rule: Rule, orderId: string, extra: Record<string, string> = {}) {
  const o = await orderOwner(orderId);
  if (!o) return;
  const d = (await deliveryFor([orderId])).get(orderId);
  const vars = {
    number: o.number, rider: d?.riderName ?? 'Your rider', tracking: d?.trackingUrl ?? 'in the app',
    refund: o.paymentMethod === 'online' ? 'Your refund is on its way.' : '', ...extra,
  };

  if (rule.to === 'outlet') {
    const phone = (await getOutlet(o.outletId)).phone;
    if (!phone) return logger.warn({ outletId: o.outletId, key: rule.key }, 'outlet has no phone for alerts');
    if (rule.sms) await sendSms(brandId, rule.key, phone, vars);
    const c = rule.call && (await template(brandId, rule.key, 'call'));
    if (c) await calls.call({ to: phone, message: render(c.body, vars) });
    return;
  }

  const customer = await getCustomer(o.customerId);
  if (!customer) return; // deleted (DPDP): nothing to send
  let pushed = false;
  const tokens = rule.push ? await customerTokens(customer.id) : [];
  const invalid = await sendPush(brandId, rule.key, tokens, vars, { orderId, type: rule.key });
  if (invalid) {
    await dropTokens(invalid);
    pushed = invalid.length < tokens.length;
  }
  if (rule.sms === 'always' || (rule.sms === 'fallback' && !pushed)) await sendSms(brandId, rule.key, customer.phone, vars);
}

type OrderEvent = { orderId: string; from?: string | null; amountPaise?: number };
for (const [event, rule] of Object.entries(RULES)) {
  subscribe<OrderEvent>(event, `notifications:${event}`, (e) => withBrand(e.brandId!, async () => {
    if (event === 'order.cancelled' && e.payload.from === 'PENDING_PAYMENT') return; // never placed: nothing to tell
    const extra: Record<string, string> = e.payload.amountPaise === undefined ? {} : { amount: (e.payload.amountPaise / 100).toFixed(2) };
    await notify(e.brandId!, rule, e.aggregateId, extra);
  }));
}
