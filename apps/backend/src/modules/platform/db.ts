import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { config } from '../../config.js';
import { als, ctx, type RequestContext } from './context.js';

let appPool: pg.Pool | undefined;
let platformPool: pg.Pool | undefined;

const pools = () => {
  appPool ??= new pg.Pool({ connectionString: config().DATABASE_URL, max: 10 });
  platformPool ??= new pg.Pool({ connectionString: config().DATABASE_URL_PLATFORM, max: 10 });
  return { appPool, platformPool };
};

/** The current request's brand-scoped transaction. Throws outside one, so no query runs unscoped by accident. */
export function db(): NodePgDatabase {
  const tx = ctx()?.tx;
  if (!tx) throw new Error('db() called outside a request transaction; use platformDb() or withBrand()');
  return tx;
}

/** app_platform connection: bypasses RLS. Only for platform routes, identity and the worker. */
export function platformDb(): NodePgDatabase {
  return drizzle(pools().platformPool);
}

/**
 * Runs fn in one app_user transaction with app.brand_id set (LLD 7.2).
 * Nested calls reuse the outer transaction.
 */
export async function withBrand<T>(brandId: string | null, fn: () => Promise<T>, base?: Partial<RequestContext>): Promise<T> {
  const outer = ctx();
  if (outer?.tx && outer.brandId === brandId) return fn();
  const client = await pools().appPool.connect();
  const store: RequestContext = { traceId: base?.traceId ?? outer?.traceId ?? '', auth: base?.auth ?? outer?.auth, brandId, afterCommit: [] };
  let ok = false;
  try {
    await client.query('begin');
    await client.query(`select set_config('app.brand_id', $1, true), set_config('app.role', 'app', true)`, [brandId ?? '']);
    store.tx = drizzle(client);
    const result = await als.run(store, fn);
    await client.query('commit');
    ok = true;
    return result;
  } catch (e) {
    await client.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    client.release();
    if (ok) for (const f of store.afterCommit) await f();
  }
}

export async function closeDb() {
  await Promise.all([appPool?.end(), platformPool?.end()]);
  appPool = platformPool = undefined;
}
