import type { TestProject } from 'vitest/node';
import pg from 'pg';
import { migrate } from '../src/migrate.js';

/**
 * Gives the tests a fresh, migrated database and a Redis.
 * With TEST_DATABASE_URL (an owner connection) and TEST_REDIS_URL set, those servers are used and a throwaway
 * database is created on them; otherwise PostGIS and Redis are started with Testcontainers.
 */
export default async function setup(project: TestProject) {
  const stops: Array<() => Promise<unknown>> = [];
  let ownerUrl = process.env.TEST_DATABASE_URL;
  let redisUrl = process.env.TEST_REDIS_URL;
  if (!ownerUrl) {
    const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
    const c = await new PostgreSqlContainer('postgis/postgis:16-3.4').start();
    stops.push(() => c.stop());
    ownerUrl = c.getConnectionUri();
  }
  if (!redisUrl) {
    const { RedisContainer } = await import('@testcontainers/redis');
    const r = await new RedisContainer('redis:7-alpine').start();
    stops.push(() => r.stop());
    redisUrl = r.getConnectionUrl();
  }

  const dbName = `airtribe_test_${Date.now()}`;
  const admin = new pg.Client({ connectionString: ownerUrl });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  const url = new URL(ownerUrl);
  url.pathname = `/${dbName}`;
  process.env.APP_USER_PASSWORD = 'app_user_test';
  process.env.APP_PLATFORM_PASSWORD = 'app_platform_test';
  await migrate(url.toString(), () => undefined);
  const as = (user: string, pw: string) => Object.assign(new URL(url.toString()), { username: user, password: pw }).toString();

  project.provide('env', {
    NODE_ENV: 'test',
    DATABASE_URL: as('app_user', 'app_user_test'),
    DATABASE_URL_PLATFORM: as('app_platform', 'app_platform_test'),
    OWNER_DATABASE_URL: url.toString(),
    REDIS_URL: redisUrl,
    LOG_LEVEL: 'silent',
  });

  return async () => {
    await admin.query(`drop database if exists ${dbName} with (force)`);
    await admin.end();
    for (const stop of stops) await stop();
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    env: Record<string, string>;
  }
}
