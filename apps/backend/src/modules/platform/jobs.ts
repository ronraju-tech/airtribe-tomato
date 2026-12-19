import type { DomainEvent } from '@airtribe/contracts';
import { sql } from 'drizzle-orm';
import { ctx } from './context.js';
import { db, platformDb } from './db.js';
import { ProviderError } from './errors.js';
import { logger } from './logger.js';

/*
 * Outbox relay and job runner (LLD 8.1 to 8.3), on Postgres instead of BullMQ: the API on Vercel enqueues
 * in its own transaction and the worker (MODE=worker, container host) polls.
 * shortcut: one Postgres table as the queue; fine at MVP volume (300 orders/min). Move hot queues to a broker if job lag alerts fire.
 */

export type Job<P = unknown> = { id: string; handler: string; payload: P; attempts: number; maxAttempts: number; traceId: string | null };
type Handler = { run: (payload: any, job: Job<any>) => Promise<void>; maxAttempts: number };

const handlers = new Map<string, Handler>();
const subscribers = new Map<string, string[]>();

/** Retry budgets per LLD 8.3 queue. */
export const RETRIES = { events: 8, timers: 3, webhooks: 10, delivery: 5, notify: 5, campaigns: 3 } as const;

export function defineHandler<P>(name: string, maxAttempts: number, run: (payload: P, job: Job<P>) => Promise<void>) {
  if (handlers.has(name)) throw new Error(`Handler ${name} already defined`);
  handlers.set(name, { run, maxAttempts });
}

/** Subscribes a handler to an outbox event type; it receives the DomainEvent envelope. */
export function subscribe<P>(eventType: string, name: string, run: (event: DomainEvent<string, P>, job: Job) => Promise<void>, maxAttempts: number = RETRIES.events) {
  defineHandler(name, maxAttempts, run);
  subscribers.set(eventType, [...(subscribers.get(eventType) ?? []), name]);
}

/**
 * Schedules a job. A deterministic id makes re-scheduling a no-op (timers like {orderId}:accept).
 * Inside a request it joins the request transaction, so it only exists if the request commits.
 */
export async function enqueue(id: string, handler: string, payload: unknown, opts: { runAt?: Date } = {}) {
  if (!handlers.has(handler)) throw new Error(`Unknown job handler ${handler}`);
  const c = ctx();
  const conn = c?.tx ?? platformDb();
  await conn.execute(sql`
    insert into platform.jobs (id, handler, payload, run_at, max_attempts, trace_id)
    values (${id}, ${handler}, ${JSON.stringify(payload)}::jsonb, ${(opts.runAt ?? new Date()).toISOString()}, ${handlers.get(handler)!.maxAttempts}, ${c?.traceId ?? null})
    on conflict (id) do nothing`);
}

/** Writes an outbox row in the current request transaction (LLD 8.1). */
export async function emit(type: string, aggregateId: string, payload: unknown) {
  const c = ctx();
  await db().execute(sql`
    insert into platform.outbox (brand_id, type, aggregate_id, payload, trace_id)
    values (${c?.brandId ?? null}, ${type}, ${aggregateId}, ${JSON.stringify(payload)}::jsonb, ${c?.traceId ?? null})`);
}

/** Fans unpublished outbox rows out to one job per subscriber. Returns rows published. */
export async function relayOutbox(limit = 200): Promise<number> {
  return platformDb().transaction(async (tx) => {
    const { rows } = await tx.execute<{ id: string; brand_id: string | null; type: string; aggregate_id: string; payload: unknown; trace_id: string | null; created_at: Date }>(sql`
      select id, brand_id, type, aggregate_id, payload, trace_id, created_at from platform.outbox
      where published_at is null order by id limit ${limit} for update skip locked`);
    for (const r of rows) {
      const event: DomainEvent = { id: String(r.id), type: r.type, brandId: r.brand_id, aggregateId: r.aggregate_id, occurredAt: new Date(r.created_at).toISOString(), traceId: r.trace_id ?? '', payload: r.payload, version: 1 };
      for (const h of subscribers.get(r.type) ?? []) {
        await tx.execute(sql`
          insert into platform.jobs (id, handler, payload, max_attempts, trace_id)
          values (${`${r.id}:${h}`}, ${h}, ${JSON.stringify(event)}::jsonb, ${handlers.get(h)!.maxAttempts}, ${r.trace_id})
          on conflict (id) do nothing`);
      }
    }
    if (rows.length) await tx.execute(sql`update platform.outbox set published_at = now() where id = any(${`{${rows.map((r) => r.id).join(',')}}`}::bigint[])`);
    return rows.length;
  });
}

/** Claims and runs due jobs. Failures back off exponentially from 2 s; exhausted jobs land in the dead-letter list. */
export async function runDueJobs(limit = 20): Promise<number> {
  const { rows } = await platformDb().execute<{ id: string; handler: string; payload: unknown; attempts: number; max_attempts: number; trace_id: string | null }>(sql`
    update platform.jobs set locked_until = now() + interval '5 minutes', attempts = attempts + 1
    where id in (
      select id from platform.jobs
      where done_at is null and dead_at is null and run_at <= now() and (locked_until is null or locked_until < now())
      order by run_at limit ${limit} for update skip locked)
    returning id, handler, payload, attempts, max_attempts, trace_id`);
  await Promise.all(rows.map(async (r) => {
    const job: Job = { id: r.id, handler: r.handler, payload: r.payload, attempts: r.attempts, maxAttempts: r.max_attempts, traceId: r.trace_id };
    try {
      const h = handlers.get(r.handler);
      if (!h) throw new ProviderError('jobs', false, `no handler ${r.handler}`);
      await h.run(r.payload, job);
      await platformDb().execute(sql`update platform.jobs set done_at = now(), locked_until = null, last_error = null where id = ${r.id}`);
    } catch (e) {
      const dead = r.attempts >= r.max_attempts || (e instanceof ProviderError && !e.retryable);
      const backoffS = 2 * 2 ** (r.attempts - 1);
      logger.warn({ err: e, jobId: r.id, attempt: r.attempts, dead, traceId: r.trace_id }, 'job failed');
      await platformDb().execute(sql`
        update platform.jobs set locked_until = null, last_error = ${String(e instanceof Error ? e.stack ?? e.message : e).slice(0, 4000)},
          dead_at = case when ${dead} then now() end, run_at = now() + make_interval(secs => ${backoffS})
        where id = ${r.id}`);
    }
  }));
  return rows.length;
}

export async function listDeadJobs(limit = 100) {
  const { rows } = await platformDb().execute(sql`select id, handler, attempts, last_error, dead_at from platform.jobs where dead_at is not null order by dead_at desc limit ${limit}`);
  return rows;
}

/** Puts a dead job back in the queue; false if there is no dead job with this id. */
export async function replayDeadJob(id: string) {
  const { rows } = await platformDb().execute(sql`update platform.jobs set dead_at = null, attempts = 0, run_at = now(), last_error = null where id = ${id} and dead_at is not null returning 1`);
  return rows.length > 0;
}

/** Deletes published outbox rows and finished jobs older than 7 days (LLD 8.1). */
export async function cleanup() {
  await platformDb().execute(sql`delete from platform.outbox where published_at < now() - interval '7 days'`);
  await platformDb().execute(sql`delete from platform.jobs where done_at < now() - interval '7 days'`);
}

const periodic: { name: string; everyMs: number; run: () => Promise<unknown>; last: number }[] = [];
/** Registers work the worker runs every `everyMs` (sweepers). Each worker runs it, so it must be idempotent. */
export function every(name: string, everyMs: number, run: () => Promise<unknown>) {
  periodic.push({ name, everyMs, run, last: 0 });
}

/** Worker loop: relay every 200 ms, run due jobs and periodic sweeps, clean up hourly. Resolves when stop() is called. */
export function startWorker(intervalMs = 200) {
  let running = true;
  let lastCleanup = 0;
  const done = (async () => {
    while (running) {
      try {
        const relayed = await relayOutbox();
        const ran = await runDueJobs();
        if (Date.now() - lastCleanup > 3_600_000) { await cleanup(); lastCleanup = Date.now(); }
        for (const p of periodic.filter((x) => Date.now() - x.last >= x.everyMs)) {
          p.last = Date.now();
          await p.run().catch((e: unknown) => logger.error({ err: e, task: p.name }, 'periodic task failed'));
        }
        if (!relayed && !ran) await new Promise((r) => setTimeout(r, intervalMs));
      } catch (e) {
        logger.error({ err: e }, 'worker loop error');
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  })();
  return { stop: async () => { running = false; await done; } };
}
