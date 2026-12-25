# Restaurant Airtribe

Multi-tenant direct ordering, delivery and CRM for restaurants in India. This repo follows the MVP low-level
design: one pnpm + Turborepo monorepo, a NestJS modular monolith that runs as `MODE=api` (on Vercel) or
`MODE=worker` (on a small container host), and shared Zod contracts.

```
apps/backend        NestJS API and worker (modules under src/modules, one facade each: *.public.ts)
apps/web            Next.js customer site (Phase 3)
apps/console        Outlet console PWA (Phase 4)
apps/admin          Vite + React brand and platform admin (Phase 2)
apps/mobile         Expo app, built per brand (Phase 6)
packages/contracts  Zod schemas, OpenAPI generator, event envelope
packages/api-client Typed client generated from the OpenAPI file
packages/config     Shared tsconfig
```

Planning documents: [PRD](docs/planning/prd.md), [HLD and solution architecture](docs/planning/architecture.md),
[low-level design](docs/planning/low-level-design.md) and [MVP implementation tasks](docs/planning/implementation-tasks.md).

## Run it locally

```sh
docker compose up -d            # PostGIS and Redis
pnpm install
pnpm build
cp apps/backend/.env.example apps/backend/.env
cd apps/backend
node --env-file=.env dist/migrate.js
node --env-file=.env dist/seed.js         # two test brands: masala-zone.localhost and burger-barn.localhost
node --env-file=.env dist/main.js         # API on :3000
MODE=worker node --env-file=.env dist/main.js
```

Staff logins from the seed use the password `password123`; OTPs go to a fake SMS provider that logs them in development.

### Demo data

`SEED_STAFF_PASSWORD=<pick one> node --env-file=.env dist/demo-seed.js` adds three made-up brands (Spice Route Kitchen,
Bun & Patty Co., Dosa Daily) with seven outlets in Bengaluru, Mumbai and Pune, hours, delivery zones, full menus with
modifiers, and staff: `admin@demo.airtribe.test`, `owner.<brand slug>@demo.airtribe.test` and
`manager.<brand slug>.<outlet>@demo.airtribe.test`. Ids are fixed, so re-running updates the same rows; the data lives in
`apps/backend/src/demo-data.ts`. Storefronts: `spice-route.localhost`, `bun-patty.localhost`, `dosa-daily.localhost`.

Staging: run the **Seed demo data** workflow from the Actions tab (repo secret `SEED_STAFF_PASSWORD` sets the staff password).
SMS is not wired up yet, so set `DEMO_STAFF_OTP` (any 6 digits) on the staging API to sign in to the demo accounts with that
code. It only ever applies to `@demo.airtribe.test` accounts; never set it in production.

Admin app: `pnpm --filter @airtribe/admin dev` serves it on http://localhost:5174 and proxies `/v1` to the API on :3000. Sign in as `owner@masala-zone.test` (brand) or `admin@platform.test` (platform).

## Tests

`pnpm test` starts PostGIS and Redis with Testcontainers. To use servers you already run, set
`TEST_DATABASE_URL` (an owner connection) and `TEST_REDIS_URL`; a throwaway database is created per run.

The cross-brand suite (`apps/backend/test/cross-brand.test.ts`) fails if any route lacks a brand isolation case,
and `test/openapi.test.ts` fails if a route is missing from `packages/contracts/openapi.json`.
After changing contracts, run `pnpm openapi` and commit the result; CI checks for drift.

## Rules worth knowing

- Money is integer paise; tax rates are basis points.
- A module imports another only through its `*.public.ts` (ESLint `local/module-boundaries`).
- Every route declares `@AccessRule({ brand, auth, roles })`; a route without one is refused.
- Request handlers run in one transaction as `app_user` with `app.brand_id` set, so Postgres RLS scopes every query.
- Side effects go through the outbox (`emit`) and run in the worker; timers are jobs with deterministic ids (`enqueue`).
