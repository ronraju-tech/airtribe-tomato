import { sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { defineHandler, enqueue, every, platformDb, RETRIES } from '../platform/platform.public.js';
import { paymentProvider } from './payments.js';

const IST_MS = 330 * 60_000;

/**
 * Pulls the gateway's settlement report for an IST day and matches each line to our payment or refund (T50).
 * Re-running a day updates the same rows.
 */
export async function reconcile(date: string) {
  const lines = await paymentProvider().fetchSettlements(date);
  for (const l of lines) {
    let ref: { id: string; brand_id: string; amount_paise: string; status: string } | undefined;
    if (l.kind === 'payment') ref = (await platformDb().execute<NonNullable<typeof ref>>(sql`select id, brand_id, amount_paise, status from payments.payments where provider_payment_id = ${l.providerEntityId}`)).rows[0];
    if (l.kind === 'refund') ref = (await platformDb().execute<NonNullable<typeof ref>>(sql`select id, brand_id, amount_paise, 'captured' as status from payments.refunds where provider_refund_id = ${l.providerEntityId}`)).rows[0];
    const mismatch = l.kind !== 'payment' && l.kind !== 'refund' ? 'other'
      : !ref ? 'unknown' : ref.status !== 'captured' ? 'not_captured' : Number(ref.amount_paise) !== l.amountPaise ? 'amount' : null;
    await platformDb().execute(sql`
      insert into payments.settlement_lines (id, brand_id, settled_on, provider_settlement_id, kind, provider_entity_id, amount_paise, fee_paise, payment_id, refund_id, matched, mismatch)
      values (${uuidv7()}, ${ref?.brand_id ?? null}, ${date}, ${l.providerSettlementId}, ${l.kind}, ${l.providerEntityId}, ${l.amountPaise}, ${l.feePaise},
        ${l.kind === 'payment' ? ref?.id ?? null : null}, ${l.kind === 'refund' ? ref?.id ?? null : null}, ${mismatch === null}, ${mismatch})
      on conflict (kind, provider_entity_id) do update set brand_id = excluded.brand_id, settled_on = excluded.settled_on, provider_settlement_id = excluded.provider_settlement_id,
        amount_paise = excluded.amount_paise, fee_paise = excluded.fee_paise, payment_id = excluded.payment_id, refund_id = excluded.refund_id, matched = excluded.matched, mismatch = excluded.mismatch`);
  }
  return lines.length;
}

/** The day's report: totals, lines that did not match, and captured payments captured two or more IST days earlier and still not settled. */
export async function reconciliationReport(date: string) {
  const { rows: [t] } = await platformDb().execute<{ lines: number; matched: number; settled: string; fee: string }>(sql`
      select count(*)::int as lines, count(*) filter (where matched)::int as matched,
        coalesce(sum(amount_paise) filter (where kind = 'payment'), 0) as settled, coalesce(sum(fee_paise), 0) as fee
      from payments.settlement_lines where settled_on = ${date}`);
  const { rows: bad } = await platformDb().execute<{ kind: string; provider_entity_id: string; amount_paise: string; mismatch: string; brand_name: string | null }>(sql`
      select l.kind, l.provider_entity_id, l.amount_paise, l.mismatch, b.name as brand_name
      from payments.settlement_lines l left join tenant.brands b on b.id = l.brand_id
      where l.settled_on = ${date} and not l.matched order by l.kind, l.provider_entity_id limit 500`);
  const { rows: open } = await platformDb().execute<{ id: string; order_id: string; amount_paise: string; captured_at: Date; brand_name: string }>(sql`
      select p.id, p.order_id, p.amount_paise, p.captured_at, b.name as brand_name
      from payments.payments p join tenant.brands b on b.id = p.brand_id
      where p.status = 'captured'
        and p.captured_at < (${date}::date - 2)::timestamp - interval '5 hours 30 minutes'
        and p.captured_at >= (${date}::date - 30)::timestamp - interval '5 hours 30 minutes'
        and not exists (select 1 from payments.settlement_lines l where l.payment_id = p.id and l.settled_on <= ${date})
      order by p.captured_at limit 500`);
  return {
    date, lines: t!.lines, matched: t!.matched, settledPaise: Number(t!.settled), feePaise: Number(t!.fee),
    mismatches: bad.map((r) => ({ kind: r.kind, providerEntityId: r.provider_entity_id, amountPaise: Number(r.amount_paise), reason: r.mismatch, brandName: r.brand_name })),
    unsettled: open.map((r) => ({ paymentId: r.id, brandName: r.brand_name, orderId: r.order_id, amountPaise: Number(r.amount_paise), capturedAt: new Date(r.captured_at).toISOString() })),
  };
}

/** Once it is 06:00 IST, queues yesterday's run; the job id makes it once a day however many workers check. */
export async function scheduleReconcile(now = new Date()) {
  const ist = new Date(now.getTime() + IST_MS);
  if (ist.getUTCHours() < 6) return;
  const date = new Date(ist.getTime() - 86_400_000).toISOString().slice(0, 10);
  await enqueue(`reconcile:${date}`, 'payments.reconcile', { date });
}

defineHandler<{ date: string }>('payments.reconcile', RETRIES.timers, async (p) => { await reconcile(p.date); });
every('payments.reconcile.schedule', 60_000, scheduleReconcile);
