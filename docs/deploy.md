# Deploying: Vercel for the API and web apps, a container host for the worker

This covers T03 (Vercel staging) and T60 (worker container). Production (T56) is Terraform in `infra/production`,
released by the **Deploy production** workflow; its README has the setup.
Creating accounts, linking the Marketplace integrations and adding secrets need the owner's credentials.

## Pieces

| Piece | Where | Notes |
|---|---|---|
| API (`apps/backend`, MODE=api) | Vercel project, root directory `apps/backend`, region `bom1` | `vercel.json` rewrites every path to `api/index.js`, which serves the Nest app from `dist/vercel.js` |
| Web, console, admin | One Vercel project each, `bom1` | Added as those apps are built (T19, T24, T34) |
| Worker (MODE=worker) | Small container host in Mumbai (for example AWS Lightsail, Fly.io `bom`, or a DigitalOcean BLR droplet) | `apps/backend/Dockerfile`, one replica is enough for the MVP; two is safe, jobs are claimed with `skip locked` |
| Postgres 16 + PostGIS | Neon via the Vercel Marketplace, region `aws-ap-south-1` | Use the **pooled** URL for the API and the direct URL for migrations and the worker |
| Redis | Upstash via the Vercel Marketplace, region `ap-south-1` | Rate limits, OTPs, brand cache |

## One-time setup

1. Create the Vercel project from this repo with root directory `apps/backend`. Vercel reads `vercel.json`.
2. Add Neon and Upstash from the Marketplace and connect them to the project.
3. In Neon, enable PostGIS is done by the first migration; run it once from a machine that can reach Neon:
   ```sh
   MIGRATION_DATABASE_URL=<neon direct owner url> APP_USER_PASSWORD=<new> APP_PLATFORM_PASSWORD=<new> node apps/backend/dist/migrate.js
   ```
   Neon must allow the `app_platform` role to have `BYPASSRLS`. If it refuses, tell the team before going further: the fallback is to run platform code as the table owner.
4. Set these environment variables on the Vercel project (Production and Preview):
   - `DATABASE_URL` = Neon **pooled** URL with user `app_user`
   - `DATABASE_URL_PLATFORM` = Neon pooled URL with user `app_platform`
   - `REDIS_URL` = Upstash `rediss://` URL
   - `JWT_PRIVATE_KEY` (PKCS8 PEM; `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048`), `JWT_KID` (e.g. `2026-12`)
   - `OTP_SECRET` (32+ random bytes), `NODE_ENV=production`, optionally `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT`
5. Worker: build and run the image with the same variables, using Neon's **direct** URLs:
   ```sh
   docker build -f apps/backend/Dockerfile -t airtribe-backend .
   docker run -d --restart=always --env-file worker.env airtribe-backend
   ```
6. Every pull request gets a Vercel preview deploy. Give previews a Neon branch database so they never touch staging data.

## Why the request transaction works behind Neon's pooler

Each request sets `app.brand_id` with `set_config(..., true)`, which lasts only for that transaction, and runs all its
queries in that transaction. PgBouncer in transaction mode keeps a transaction on one server connection, so the
setting cannot leak to another request.

## Open items for T61 (needs a real Vercel deploy)

- Cold start time of the Nest function, and whether Fluid compute keeps it warm enough at pilot traffic.
- Connection counts from many function instances through the Neon pooler.
- Realtime (T31): Socket.IO over Vercel WebSockets with the Redis adapter, or on the worker host instead.

Verified locally so far: the `api/index.js` entry serves requests as a plain Node handler from the `pnpm deploy`
output, and the worker image layout starts and polls jobs.
