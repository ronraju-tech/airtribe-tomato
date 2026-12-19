import { and, eq, inArray, sql } from 'drizzle-orm';
import { activeCouponCode, customerTokens, dropTokens, marketingPhones, segmentCustomerIds } from '../crm/crm.public.js';
import { sendPush, sendSms } from '../notifications/notifications.public.js';
import { db, defineHandler, emit, enqueue, RETRIES, withBrand } from '../platform/platform.public.js';
import { getBrand } from '../tenant/tenant.public.js';
import { campaignMessages, campaigns, segments } from './schema.js';

export const BATCH = 500;
const IST_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** Promotional messages go out 9 AM to 9 PM IST only (TRAI); a time outside moves to the next 9 AM. */
export function sendableAt(d: Date) {
  const ist = d.getTime() + IST_MS;
  const msInDay = ((ist % DAY_MS) + DAY_MS) % DAY_MS;
  const dayStart = ist - msInDay;
  if (msInDay >= 9 * 3_600_000 && msInDay < 21 * 3_600_000) return d;
  const next9 = dayStart + 9 * 3_600_000 + (msInDay >= 21 * 3_600_000 ? DAY_MS : 0);
  return new Date(next9 - IST_MS);
}

type Start = { brandId: string; campaignId: string };
type Batch = Start & { n: number; customerIds: string[] };

defineHandler<Start>('campaigns.start', RETRIES.campaigns, (p) => withBrand(p.brandId, async () => {
  const [c] = await db().select().from(campaigns).where(eq(campaigns.id, p.campaignId));
  if (c?.status !== 'scheduled') return; // cancelled, or already started by a retry
  const [seg] = await db().select().from(segments).where(eq(segments.id, c.segmentId));
  const ids = await segmentCustomerIds(seg!.rules);
  const batches = Math.ceil(ids.length / BATCH);
  await db().update(campaigns).set({ status: batches ? 'sending' : 'sent', stats: { targeted: ids.length, batches, batchesDone: 0 } }).where(eq(campaigns.id, c.id));
  if (!batches) return emit('campaign.sent', c.id, { targeted: 0 });
  // shortcut: all batches due at once; the job runner's per-tick limit is the only throttle. Add provider rate limits when a real SMS provider is wired.
  for (let n = 0; n < batches; n++) {
    await enqueue(`${c.id}:batch:${n}`, 'campaigns.batch', { ...p, n, customerIds: ids.slice(n * BATCH, (n + 1) * BATCH) } satisfies Batch);
  }
}));

defineHandler<Batch>('campaigns.batch', RETRIES.campaigns, (p) => withBrand(p.brandId, async () => {
  const [c] = await db().select().from(campaigns).where(eq(campaigns.id, p.campaignId));
  if (c?.status !== 'sending') return;
  const now = new Date();
  const at = sendableAt(now);
  if (at > now) return enqueue(`${c.id}:batch:${p.n}:${at.getTime()}`, 'campaigns.batch', p, { runAt: at });

  // A retried batch skips customers it already reached.
  const done = new Set((await db().select({ id: campaignMessages.customerId }).from(campaignMessages)
    .where(and(eq(campaignMessages.campaignId, c.id), inArray(campaignMessages.customerId, p.customerIds)))).map((r) => r.id));
  const todo = p.customerIds.filter((id) => !done.has(id));
  const phones = new Map((await marketingPhones(todo)).map((r) => [r.id, r.phone]));
  const brand = await getBrand(p.brandId);
  const couponCode = c.couponId ? await activeCouponCode(c.couponId) : null;
  const vars = { brandName: brand?.name ?? '', couponCode: couponCode ?? '', ...c.vars };

  for (const customerId of todo) {
    let messageId: string | null = null;
    const phone = phones.get(customerId); // missing: opted out or deleted since the start
    if (phone && c.channel === 'sms') messageId = await sendSms(p.brandId, c.templateKey, phone, vars);
    if (phone && c.channel === 'push') {
      const tokens = await customerTokens(customerId);
      const invalid = await sendPush(p.brandId, c.templateKey, tokens, vars, { campaignId: c.id });
      if (invalid) { await dropTokens(invalid); if (invalid.length < tokens.length) messageId = `push:${c.id}:${customerId}`; }
    }
    await db().insert(campaignMessages).values({ campaignId: c.id, customerId, brandId: p.brandId, messageId, status: messageId ? 'sent' : 'skipped' }).onConflictDoNothing();
  }

  const [r] = await db().update(campaigns)
    .set({ stats: sql`jsonb_set(${campaigns.stats}, '{batchesDone}', to_jsonb(coalesce((${campaigns.stats}->>'batchesDone')::int, 0) + 1))` })
    .where(eq(campaigns.id, c.id)).returning({ stats: campaigns.stats });
  if (r!.stats.batchesDone === r!.stats.batches) {
    await db().update(campaigns).set({ status: 'sent' }).where(and(eq(campaigns.id, c.id), eq(campaigns.status, 'sending')));
    await emit('campaign.sent', c.id, { targeted: r!.stats.targeted });
  }
}));
