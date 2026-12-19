import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { customers } from '../src/modules/crm/schema.js';
import { closeDb, db, withBrand } from '../src/modules/platform/db.js';
import { brands } from '../src/modules/tenant/schema.js';
import type { Seed } from '../src/seed.js';
import { resetData } from './harness.js';
import { closeRedis } from '../src/modules/platform/redis.js';

let seed: Seed;
beforeEach(async () => { seed = await resetData(); });
afterAll(async () => { await closeDb(); await closeRedis(); });

describe('row-level security', () => {
  it('is enabled and forced on every table with a brand_id column', async () => {
    const c = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL });
    await c.connect();
    const { rows } = await c.query<{ t: string; rls: boolean; forced: boolean; policies: number }>(`
      select format('%I.%I', n.nspname, cl.relname) as t, cl.relrowsecurity as rls, cl.relforcerowsecurity as forced,
        (select count(*)::int from pg_policies p where p.schemaname = n.nspname and p.tablename = cl.relname) as policies
      from pg_class cl join pg_namespace n on n.oid = cl.relnamespace
      where cl.relkind = 'r' and n.nspname not in ('pg_catalog','information_schema','public')
        and (exists (select 1 from pg_attribute a where a.attrelid = cl.oid and a.attname = 'brand_id' and not a.attisdropped)
             or (n.nspname, cl.relname) = ('tenant','brands'))`);
    await c.end();
    // Identity is only reachable through app_platform (app_user has no grant on the schema).
    const exempt = new Set(['identity.staff_roles', 'identity.refresh_tokens']);
    const missing = rows.filter((r) => !exempt.has(r.t) && (!r.rls || !r.forced || r.policies === 0));
    expect(missing).toEqual([]);
    expect(rows.length).toBeGreaterThan(4);
  });

  it('app_user sees only the current brand and cannot write another brand', async () => {
    const visible = await withBrand(seed.a.id, () => db().select().from(brands));
    expect(visible.map((b) => b.id)).toEqual([seed.a.id]);
    await expect(withBrand(seed.a.id, () => db().insert(customers).values({ id: crypto.randomUUID(), brandId: seed.b.id, phone: '+919800000000' }))).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
    expect(await withBrand(null, () => db().select().from(brands))).toEqual([]);
  });

  it('app_user has no access to identity tables', async () => {
    await expect(withBrand(seed.a.id, () => db().execute(sql.raw('select * from identity.staff_users')))).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });
});
