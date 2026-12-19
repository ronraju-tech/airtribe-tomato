import type { ReportQuery } from '@airtribe/contracts';
import { sql, type SQL } from 'drizzle-orm';
import { db } from '../platform/platform.public.js';

/*
 * Reports (LLD 3.6, 4.5) as read-only queries over the order, coupon and delivery tables, scoped by RLS.
 * shortcut: no analytics roll-up tables, event handlers or materialised view yet; queries read live rows by (brand_id, created_at).
 * Move to roll-ups fed by events once report queries pass ~1 s or a read replica exists.
 */

const TZ = 'Asia/Kolkata';
const DONE = sql.raw(`('DELIVERED','COMPLETED')`);
/** Orders that reached the kitchen: not left unpaid. */
const placed = (o: string) => sql.raw(`(${o}.status <> 'PENDING_PAYMENT' and coalesce(${o}.cancel_reason, '') <> 'PAYMENT_TIMEOUT')`);
const day = (col: SQL) => sql`(${col} at time zone ${TZ})::date`;
const inRange = (col: SQL, q: ReportQuery) =>
  sql`${col} >= (${q.from}::date::timestamp at time zone ${TZ}) and ${col} < ((${q.to}::date + 1)::timestamp at time zone ${TZ})`;
const atOutlet = (col: SQL, q: ReportQuery) => (q.outletId ? sql`and ${col} = ${q.outletId}` : sql``);
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v)));
const rows = async (q: SQL) => (await db().execute<Record<string, unknown>>(q)).rows;

export async function sales(q: ReportQuery) {
  const r = await rows(sql`
    select ${day(sql`o.created_at`)}::text as day, o.outlet_id,
      count(*) filter (where ${placed('o')}) as orders,
      count(*) filter (where o.status in ${DONE}) as completed,
      count(*) filter (where o.status in ('CANCELLED','REJECTED') and ${placed('o')}) as cancelled,
      count(*) filter (where o.status in ${DONE} and o.payment_method = 'cod') as cod,
      sum(o.subtotal_paise) filter (where o.status in ${DONE}) as gross,
      sum(o.discount_paise) filter (where o.status in ${DONE}) as discount,
      sum(o.total_paise) filter (where o.status in ${DONE}) as net
    from orders.orders o
    where ${inRange(sql`o.created_at`, q)} ${atOutlet(sql`o.outlet_id`, q)}
    group by 1, 2 order by 1, 2`);
  return r.map((x) => {
    const completed = num(x.completed);
    return {
      day: String(x.day), outletId: String(x.outlet_id), orders: num(x.orders), completed, cancelled: num(x.cancelled), codOrders: num(x.cod),
      grossPaise: num(x.gross), discountPaise: num(x.discount), netPaise: num(x.net), aovPaise: completed ? Math.round(num(x.net) / completed) : 0,
    };
  });
}

export async function hourly(q: ReportQuery) {
  const r = await rows(sql`
    select ${day(sql`o.created_at`)}::text as day, extract(hour from o.created_at at time zone ${TZ})::int as hour,
      count(*) as orders, sum(o.total_paise) filter (where o.status in ${DONE}) as net
    from orders.orders o
    where ${placed('o')} and ${inRange(sql`o.created_at`, q)} ${atOutlet(sql`o.outlet_id`, q)}
    group by 1, 2 order by 1, 2`);
  return r.map((x) => ({ day: String(x.day), hour: num(x.hour), orders: num(x.orders), netPaise: num(x.net) }));
}

export async function items(q: ReportQuery) {
  const r = await rows(sql`
    select i.item_id, max(i.name) as name, sum(i.qty) as qty, sum(i.line_total_paise) as net
    from orders.order_items i join orders.orders o on o.id = i.order_id
    where o.status in ${DONE} and ${inRange(sql`o.created_at`, q)} ${atOutlet(sql`o.outlet_id`, q)}
    group by i.item_id order by net desc, name`);
  return r.map((x) => ({ itemId: String(x.item_id), name: String(x.name), qty: num(x.qty), netPaise: num(x.net) }));
}

export async function coupons(q: ReportQuery) {
  const r = await rows(sql`
    select c.id, c.code, count(*) as redemptions, sum(r.discount_paise) as discount, sum(o.total_paise) as net
    from crm.redemptions r join crm.coupons c on c.id = r.coupon_id join orders.orders o on o.id = r.order_id
    where r.status = 'redeemed' and ${inRange(sql`o.created_at`, q)} ${atOutlet(sql`o.outlet_id`, q)}
    group by c.id, c.code order by redemptions desc, c.code`);
  return r.map((x) => ({ couponId: String(x.id), code: String(x.code), redemptions: num(x.redemptions), discountPaise: num(x.discount), netPaise: num(x.net) }));
}

export async function delivery(q: ReportQuery) {
  const r = await rows(sql`
    select j.partner, count(*) as jobs,
      count(*) filter (where j.status = 'delivered') as delivered,
      count(*) filter (where j.status = 'failed') as failed,
      count(*) filter (where j.attempt > 1) as fallbacks,
      sum(coalesce(j.final_fee_paise, j.quoted_fee_paise)) filter (where j.status = 'delivered') as fee,
      avg(extract(epoch from ev.assigned - j.created_at)) filter (where j.status = 'delivered') as assign_s,
      avg(extract(epoch from ev.delivered - ev.picked)) filter (where j.status = 'delivered') as drop_s
    from delivery.jobs j
    left join lateral (
      select max(e.at) filter (where e.to_status = 'RIDER_ASSIGNED') as assigned, max(e.at) filter (where e.to_status = 'PICKED_UP') as picked,
        max(e.at) filter (where e.to_status = 'DELIVERED') as delivered
      from orders.order_events e where e.order_id = j.order_id
    ) ev on true
    where ${inRange(sql`j.created_at`, q)} ${atOutlet(sql`j.outlet_id`, q)}
    group by j.partner order by j.partner`);
  return r.map((x) => ({
    partner: String(x.partner), jobs: num(x.jobs), delivered: num(x.delivered), failed: num(x.failed), fallbacks: num(x.fallbacks),
    feePaise: num(x.fee), avgAssignS: numOrNull(x.assign_s), avgDropS: numOrNull(x.drop_s),
  }));
}

/** New: first completed order in the month. Repeat: ordered in the month after an earlier month's order. */
export async function repeat(q: ReportQuery) {
  const r = await rows(sql`
    with firsts as (
      select customer_id, date_trunc('month', min(created_at) at time zone ${TZ}) as first_month
      from orders.orders where status in ${DONE} group by customer_id
    ), active as (
      select distinct date_trunc('month', o.created_at at time zone ${TZ}) as month, o.customer_id
      from orders.orders o where o.status in ${DONE} and ${inRange(sql`o.created_at`, q)} ${atOutlet(sql`o.outlet_id`, q)}
    )
    select to_char(a.month, 'YYYY-MM') as month,
      count(*) filter (where f.first_month = a.month) as new_customers,
      count(*) filter (where f.first_month < a.month) as repeat_customers, count(*) as active
    from active a join firsts f using (customer_id)
    group by a.month order by a.month`);
  return r.map((x) => ({
    month: String(x.month), newCustomers: num(x.new_customers), repeatCustomers: num(x.repeat_customers),
    repeatRateBp: num(x.active) ? Math.round((num(x.repeat_customers) * 10_000) / num(x.active)) : 0,
  }));
}

/** CSV with a header row; cells that start like a formula are prefixed so spreadsheets show them as text. */
export function toCsv(columns: string[], items: Array<Record<string, unknown>>) {
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...items.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}
