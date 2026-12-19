import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/**
 * Applies migrations/*.sql in name order, each in its own transaction, then sets the app role passwords
 * from APP_USER_PASSWORD / APP_PLATFORM_PASSWORD when given. Needs an owner connection (MIGRATION_DATABASE_URL).
 */
export async function migrate(url: string, log = console.log) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('create schema if not exists platform; create table if not exists platform.schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
    const done = new Set((await client.query<{ name: string }>('select name from platform.schema_migrations')).rows.map((r) => r.name));
    for (const f of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await client.query('begin');
      try {
        await client.query(await readFile(join(dir, f), 'utf8'));
        await client.query('insert into platform.schema_migrations (name) values ($1)', [f]);
        await client.query('commit');
        log(`applied ${f}`);
      } catch (e) {
        await client.query('rollback');
        throw new Error(`${f}: ${(e as Error).message}`, { cause: e });
      }
    }
    for (const [role, env] of [['app_user', 'APP_USER_PASSWORD'], ['app_platform', 'APP_PLATFORM_PASSWORD']] as const) {
      const pw = process.env[env];
      if (pw) await client.query(`alter role ${role} password ${client.escapeLiteral(pw)}`);
    }
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL is required');
  await migrate(url);
}
