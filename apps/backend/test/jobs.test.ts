import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, platformDb, withBrand } from '../src/modules/platform/db.js';
import { defineHandler, emit, enqueue, listDeadJobs, relayOutbox, replayDeadJob, runDueJobs, subscribe } from '../src/modules/platform/jobs.js';
import { closeRedis } from '../src/modules/platform/redis.js';
import type { Seed } from '../src/seed.js';
import { resetData } from './harness.js';

let seed: Seed;
const seen: string[] = [];
let failuresLeft = 0;
subscribe<{ n: number }>('test.happened', 'test.record', async (e) => { seen.push(`${e.type}:${e.payload.n}:${e.brandId}`); });
defineHandler<{ n: number }>('test.flaky', 2, async () => { if (failuresLeft-- > 0) throw new Error('boom'); });

beforeEach(async () => { seed = await resetData(); seen.length = 0; });
afterAll(async () => { await closeDb(); await closeRedis(); });

const makeDue = () => platformDb().execute(sql`update platform.jobs set run_at = now() where done_at is null`);

describe('outbox and jobs', () => {
  it('publishes only committed events, once per subscriber', async () => {
    await withBrand(seed.a.id, () => emit('test.happened', seed.a.id, { n: 1 }));
    await expect(withBrand(seed.a.id, async () => { await emit('test.happened', seed.a.id, { n: 2 }); throw new Error('rollback'); })).rejects.toThrow();
    expect(await relayOutbox()).toBe(1);
    expect(await relayOutbox()).toBe(0);
    await runDueJobs();
    await runDueJobs();
    expect(seen).toEqual([`test.happened:1:${seed.a.id}`]);
  });

  it('retries with backoff, dead-letters after the budget and replays', async () => {
    failuresLeft = 5;
    await enqueue('flaky-1', 'test.flaky', { n: 1 });
    await enqueue('flaky-1', 'test.flaky', { n: 1 }); // same id: no duplicate
    await runDueJobs();
    await makeDue();
    await runDueJobs();
    const dead = await listDeadJobs();
    expect(dead.map((d) => d.id)).toEqual(['flaky-1']);
    failuresLeft = 0;
    await replayDeadJob('flaky-1');
    await runDueJobs();
    const { rows } = await platformDb().execute<{ done_at: Date | null }>(sql`select done_at from platform.jobs where id = 'flaky-1'`);
    expect(rows[0]!.done_at).not.toBeNull();
  });

  it('a delayed job does not run before its time', async () => {
    await enqueue('later-1', 'test.flaky', { n: 1 }, { runAt: new Date(Date.now() + 60_000) });
    expect(await runDueJobs()).toBe(0);
  });
});
