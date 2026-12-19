import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { routes, startApp, stopApp } from './harness.js';

let app: INestApplication;
beforeAll(async () => { app = await startApp(); });
afterAll(() => stopApp(app));

it('every served route is in the committed OpenAPI file, and nothing extra', () => {
  const spec = JSON.parse(readFileSync(new URL('../../../packages/contracts/openapi.json', import.meta.url), 'utf8')) as { paths: Record<string, Record<string, unknown>> };
  const documented = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p.replace(/\{(\w+)\}/g, ':$1')}`)).sort();
  expect(routes(app)).toEqual(documented);
});
