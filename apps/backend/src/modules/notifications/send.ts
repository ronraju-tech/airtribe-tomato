import { and, eq, isNull, or } from 'drizzle-orm';
import { customerTokens, dropTokens, getCustomer } from '../crm/crm.public.js';
import { deliveryFor, orderOwner } from '../orders/orders.public.js';
import { getOutlet } from '../outlets/outlets.public.js';
import { db, logger, subscribe, withBrand } from '../platform/platform.public.js';
import { calls, push, sms } from './notifications.public.js';
import { templates } from './schema.js';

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
const SENDER_ID = 'ATRIBE'; // shortcut: one platform sender id; per-brand headers once brands register their own on DLT

/** The brand's template, else the platform default. */
async function template(brandId: string, key: string, channel: 'push' | 'sms' | 'call') {
  const rows = await db().select().from(templates)
    .where(and(eq(templates.key, key), eq(templates.channel, channel), or(isNull(templates.brandId), eq(templates.brandId, brandId))));
  return rows.find((r) => r.brandId) ?? rows[0];
}
const SLOT = /{{(\w+)}}/g;
export const render = (body: string, vars: Record<string, string>) => body.replace(SLOT, (_, k: string) => vars[k] ?? '');
/** DLT templates take positional values in slot order. */
export const slotValues = (body: string, vars: Record<string, string>) => [...body.matchAll(SLOT)].map((m) => vars[m[1]!] ?? '');

async function sendSms(brandId: string, key: string, to: string, vars: Record<string, string>) {
  const t = await template(brandId, key, 'sms');
  if (!t?.dltTemplateId) return logger.warn({ key }, 'no sms template');
  await sms.send({ to, dltTemplateId: t.dltTemplateId, senderId: SENDER_ID, vars: slotValues(t.body, vars) });
}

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
  const t = tokens.length ? await template(brandId, rule.key, 'push') : undefined;
  if (t) {
    const r = await push.send({ brandId, tokens, title: t.title ?? '', body: render(t.body, vars), data: { orderId, type: rule.key } });
    await dropTokens(r.invalidTokens);
    pushed = r.invalidTokens.length < tokens.length;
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
