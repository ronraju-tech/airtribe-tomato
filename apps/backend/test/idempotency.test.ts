import { Body, Controller, Module, Post } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PipelineGuard } from '../src/http/pipeline.guard.js';
import { DbContextInterceptor } from '../src/modules/platform/db-context.interceptor.js';
import { ErrorFilter } from '../src/modules/platform/error.filter.js';
import { AccessRule, db, Idempotent } from '../src/modules/platform/platform.public.js';
import type { Seed } from '../src/seed.js';
import { resetData, stopApp } from './harness.js';

let calls = 0;

@Controller('v1/store/test')
@AccessRule({ brand: 'host', auth: 'none' })
class TestController {
  @Post()
  @Idempotent()
  async create(@Body() body: { n: number }) {
    calls++;
    await db().execute(sql`select pg_sleep(0.05)`);
    return { n: body.n, call: calls };
  }
}

@Module({
  controllers: [TestController],
  providers: [
    { provide: APP_GUARD, useClass: PipelineGuard },
    { provide: APP_INTERCEPTOR, useClass: DbContextInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
class TestModule {}

let app: import("@nestjs/common").INestApplication;
let seed: Seed;
beforeAll(async () => {
  const m = await Test.createTestingModule({ imports: [TestModule] }).compile();
  app = m.createNestApplication();
  await app.init();
});
beforeEach(async () => { seed = await resetData(); calls = 0; });
afterAll(() => stopApp(app));

const post = (key: string | undefined, body: unknown) => {
  const r = request(app.getHttpServer()).post('/v1/store/test').set('Host', seed.a.host);
  return (key ? r.set('Idempotency-Key', key) : r).send(body as object);
};

describe('Idempotency-Key', () => {
  it('requires the header', async () => {
    expect((await post(undefined, { n: 1 })).body.error.code).toBe('VALIDATION_FAILED');
  });

  it('returns the stored response for a repeat and 409 for a different body', async () => {
    const key = crypto.randomUUID();
    const a = await post(key, { n: 1 }).expect(201);
    const b = await post(key, { n: 1 }).expect(201);
    expect(b.body).toEqual(a.body);
    expect(b.headers['idempotent-replay']).toBe('true');
    const c = await post(key, { n: 2 });
    expect(c.status).toBe(409);
    expect(c.body.error.code).toBe('IDEMPOTENCY_MISMATCH');
    expect(calls).toBe(1);
  });

  it('runs the handler once under 20 parallel calls', async () => {
    const key = crypto.randomUUID();
    const res = await Promise.all(Array.from({ length: 20 }, () => post(key, { n: 7 })));
    expect(res.every((r) => r.status === 201 && r.body.call === 1)).toBe(true);
    expect(calls).toBe(1);
  });
});
