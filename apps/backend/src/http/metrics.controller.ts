import { timingSafeEqual } from 'node:crypto';
import { Controller, Get, Header, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { config } from '../config.js';
import { stuckOrders } from '../modules/orders/orders.public.js';
import { outletStatusNow } from '../modules/outlets/outlets.public.js';
import { AccessRule, DomainError, openCircuits, type PipelineRequest, platformDb, redis, withBrand } from '../modules/platform/platform.public.js';
import { CONSOLE_SEEN_KEY, wsConnections } from '../modules/realtime/realtime.js';

const CONSOLE_GRACE_MS = 5 * 60_000;
type Sample = [name: string, value: number, labels?: Record<string, string>];
const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
const line = ([name, value, labels]: Sample) =>
  `${name}${labels ? `{${Object.entries(labels).map(([k, v]) => `${k}="${esc(v)}"`).join(',')}}` : ''} ${Number.isFinite(value) ? value : 'NaN'}`;

/**
 * Prometheus metrics for Grafana Cloud (LLD 8.6), computed from Postgres and Redis at scrape time so they are
 * right on serverless instances too. HTTP rate, errors and latency per route come from Vercel's observability.
 */
export async function collectMetrics(now = Date.now()): Promise<Sample[]> {
  const q = async <T>(s: ReturnType<typeof sql>) => (await platformDb().execute<T & Record<string, unknown>>(s)).rows;
  const [outbox] = await q<{ lag: number | null }>(sql`select extract(epoch from now() - min(created_at))::float as lag from platform.outbox where published_at is null`);
  const queues = await q<{ handler: string; depth: number; age: number }>(sql`
    select handler, count(*)::int as depth, extract(epoch from now() - min(run_at))::float as age
    from platform.jobs where done_at is null and dead_at is null and run_at <= now() group by handler`);
  const [dead] = await q<{ n: number }>(sql`select count(*)::int as n from platform.jobs where dead_at is not null`);
  const [orders] = await q<{ n: number }>(sql`select count(*)::int as n from orders.orders`);
  const pays = await q<{ status: string; n: number; recent: number }>(sql`
    select status, count(*)::int as n, count(*) filter (where created_at > now() - interval '10 minutes')::int as recent
    from payments.payments where status in ('captured','failed') group by status`);
  const [accept] = await q<{ p95: number | null }>(sql`
    select percentile_cont(0.95) within group (order by extract(epoch from accepted_at - created_at))::float as p95
    from orders.orders where accepted_at > now() - interval '1 hour'`);
  const fallback = await q<{ partner: string; n: number }>(sql`select partner, count(*)::int as n from delivery.jobs where attempt > 1 group by partner`);
  const captured = pays.find((p) => p.status === 'captured');
  const failed = pays.find((p) => p.status === 'failed');
  const recent = (captured?.recent ?? 0) + (failed?.recent ?? 0);

  const out: Sample[] = [
    ['airtribe_outbox_lag_seconds', outbox?.lag ?? 0],
    ['airtribe_dead_jobs', dead!.n],
    ['airtribe_orders_placed_total', orders!.n],
    ['airtribe_payments_captured_total', captured?.n ?? 0],
    ['airtribe_payments_failed_total', failed?.n ?? 0],
    ['airtribe_orders_stuck', (await stuckOrders(1000)).length],
    ['airtribe_ws_connections', wsConnections()],
    ...queues.flatMap((r): Sample[] => [['airtribe_queue_depth', r.depth, { handler: r.handler }], ['airtribe_queue_oldest_job_age_seconds', r.age, { handler: r.handler }]]),
    ...fallback.map((r): Sample => ['airtribe_delivery_fallback_total', r.n, { partner: r.partner }]),
    ...(await openCircuits(now)).map((vendor): Sample => ['airtribe_circuit_open', 1, { vendor }]),
  ];
  if (recent) out.push(['airtribe_payment_success_ratio_10m', (captured?.recent ?? 0) / recent]);
  if (accept?.p95 != null) out.push(['airtribe_order_accept_seconds_p95_1h', accept.p95]);

  // shortcut: one status lookup per outlet; fine for pilot outlet counts, batch it past a few hundred outlets.
  const seen = Object.fromEntries((await redis().zrange(CONSOLE_SEEN_KEY, 0, -1, 'WITHSCORES')).reduce<[string, number][]>((a, v, i, all) => (i % 2 ? a : [...a, [v, Number(all[i + 1])]]), []));
  let offline = 0;
  for (const o of await q<{ id: string; brand_id: string; name: string }>(sql`select id, brand_id, name from outlets.outlets where archived_at is null`)) {
    if ((await withBrand(o.brand_id, () => outletStatusNow(o.id, new Date(now)))) !== 'open') continue;
    if (now - (seen[o.id] ?? 0) <= CONSOLE_GRACE_MS) continue;
    offline++;
    out.push(['airtribe_outlet_console_offline', 1, { outlet_id: o.id, outlet: o.name }]);
  }
  out.push(['airtribe_outlets_console_offline', offline]);
  return out;
}

@Controller('v1/metrics')
@AccessRule({ brand: 'none', auth: 'none' })
export class MetricsController {
  @Get()
  @Header('content-type', 'text/plain; version=0.0.4')
  async metrics(@Req() req: PipelineRequest) {
    const token = config().METRICS_TOKEN;
    const given = Buffer.from(req.header('authorization') ?? '');
    const want = Buffer.from(`Bearer ${token}`);
    if (!token || given.length !== want.length || !timingSafeEqual(given, want)) throw new DomainError('NOT_FOUND', 'Not found');
    return `${(await collectMetrics()).map(line).join('\n')}\n`;
  }
}
