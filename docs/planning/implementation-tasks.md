# Restaurant Airtribe: MVP implementation task

## Overview

The MVP breaks into 61 tasks over 16 weeks, about 193 dev-days in total, which fits a team of two backend engineers, one frontend engineer, and part-time mobile and DevOps help. The gate at the end is 2 to 3 pilot brands live on web, on the way to 10 paying restaurants.

The tasks follow the build order in the [low-level design](low-level-design.md) (section 9.2), which itself follows the 16-week plan in the [HLD and solution architecture](architecture.md). Product scope comes from the [PRD](prd.md).

**In scope:** multi-brand web ordering, outlet console, brand admin, platform admin, Razorpay payments, two 3PL delivery partners with fallback, push and SMS notifications, coupons, segments and campaigns, reports, GST invoices, and per-brand mobile builds.

**Out of scope for the MVP:** POS integration (Petpooja is the fast-follow), shared customer accounts across brands, and printed kitchen tickets unless a pilot needs them.

**How to read the estimates:** they are ideal dev-days for one engineer, before review and bug fixing, and they are my estimates from the LLD, not team-sized. Plan on about 25% buffer on top.

| Area | Estimate (dev-days) |
| --- | --- |
| Backend | 108 |
| Frontend (web, console, admin) | 46 |
| DevOps | 14 |
| Mobile | 11 |
| Pilot onboarding and support | 10 |
| QA automation | 4 |
| **Total** | **193** |

## Hosting on Vercel

The web store, outlet console, both admins and the backend API deploy on Vercel in the Mumbai region. The background worker is the one part that does not fit, so the same image runs on a small container host in Mumbai beside Vercel (T60). This replaces the AWS Mumbai setup in the HLD; the module design in the LLD stays the same.

| Piece | HLD plan (AWS) | On Vercel | Fit |
| --- | --- | --- | --- |
| Web store (Next.js) | ECS + CloudFront | Vercel project, native Next.js | Fits |
| Outlet console and admins (Vite + React) | S3 + CloudFront | Vercel static projects | Fits |
| Backend API (NestJS, MODE=api) | ECS service | Vercel Functions with Fluid compute, region bom1 | Fits; requests stay far below the 800 s cap on Pro |
| Real-time (Socket.IO) | ECS + Redis adapter | WebSockets on Vercel Functions, Redis adapter for fan-out | Partly: each connection is pinned to one instance and closes at the function’s max duration, so the console reconnects and replays over REST, as the LLD already plans |
| Worker (MODE=worker: 200 ms outbox relay, BullMQ timers, campaigns, nightly jobs) | ECS service | No direct fit: Functions only run per request, Cron runs at most once a minute and can be missed, Queues and Daemons are beta, and Daemons run only in production | Does not fit; runs on a container host (T60) |
| Postgres 16 + PostGIS with RLS | RDS | Neon through the Vercel Marketplace, Mumbai region | Fits; Functions use the pooled connection string |
| Redis (cache, rate limits, BullMQ) | ElastiCache | Upstash Redis through the Vercel Marketplace | Fits; check BullMQ command volume against Upstash pricing |
| Item photos and invoice PDFs | S3 + resize Lambda | Vercel Blob + Image Optimization | Fits |
| Secrets | Secrets Manager | Vercel environment variables, marked sensitive | Fits; JWT key rotation becomes an env change and redeploy |
| Brand custom domains | Route 53 + CloudFront | Vercel Domains API, called from the platform admin | Fits |

The bom1 region, Neon’s Mumbai region and the API cold-start time are confirmed in the week 1 spike (T61). Sources: [WebSockets](https://vercel.com/docs/functions/websockets), [function limits](https://vercel.com/docs/functions/limitations), [Queues](https://vercel.com/docs/queues), [Cron limits](https://vercel.com/docs/schedules/limits), [background workers on Vercel](https://vercel.com/kb/guide/background-workers-on-vercel).

## Milestones

The nine phases run back to back. The week 2 vendor spikes gate the payment and delivery work in weeks 7 to 11, and the week 14 load and pen tests gate the pilot.

**Pilot brands go live on web in week 16**

| Phase | Weeks |
| --- | --- |
| Foundations | 1 to 2 |
| Catalogue and outlets | 3 to 4 |
| Pricing and web store | 5 to 6 |
| Orders and payments | 7 to 8 |
| Delivery | 9 |
| Fallback, alerts, coupons | 10 to 11 |
| Marketing, reports, mobile | 12 |
| Hardening | 13 to 14 |
| Pilot launch | 15 to 16 |

## Task list

Each phase ends with a demoable result. IDs are stable so tickets can reference them; Depends on lists the tasks that must land first.

### Weeks 1 to 2: Foundations

Done when: Two test brands are isolated, the cross-brand suite is green and both vendor spikes are written up.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T01 | Monorepo: pnpm + Turborepo, apps and packages skeleton, config presets | DevOps | 2 | none | Done |
| T02 | CI: lint, ESLint module-boundaries rule, typecheck, Vitest, OpenAPI drift check | DevOps | 2 | T01 | Done |
| T03 | Vercel staging: projects for web, console, admin and API in bom1, preview deploy per PR, env vars; Neon Postgres 16 + PostGIS and Upstash Redis through the Vercel Marketplace | DevOps | 3 | T01 | Done |
| T04 | Platform module: Drizzle, schema-per-module SQL migrations, DbContextInterceptor, RLS helper, app\_user and app\_platform roles | Backend | 3 | T01 | Done |
| T05 | Outbox table, 200 ms relay loop, job queues (section 8.3; built on a Postgres jobs table instead of BullMQ), dead-letter list | Backend | 3 | T04 | Done |
| T06 | Idempotency-Key store (24 h, body hash, IDEMPOTENCY\_MISMATCH) | Backend | 1.5 | T04 | Done |
| T07 | Error filter (DomainError, ProviderError), Pino logs with redaction, OpenTelemetry, Sentry | Backend | 2 | T01 | Done |
| T08 | Tenant module: brands, brand\_domains, settings, feature flags, TenantGuard, host cache | Backend | 2 | T04 | Done |
| T09 | Identity: customer OTP with rate limits, staff Argon2id + OTP login, RS256 JWT, refresh rotation, Auth, Role and OutletScope guards | Backend | 4 | T08 | Done |
| T10 | Cross-brand RLS test harness on Testcontainers, run on every endpoint | Backend | 2 | T04, T09 | Done |
| T11 | Spike: Razorpay Route for platform fee, split settlement and refund reversal | Backend | 2 | none | Blocked |
| T12 | Spike: compare Shadowfax, Porter, Borzo and Rapido APIs, pick two partners | Backend | 3 | none | Blocked |
| T13 | Contracts package: Zod schemas, OpenAPI 3.1 generator, generated api-client | Backend | 2 | T01 | Done |
| T60 | Worker host: run the backend image in MODE=worker on a container host in Mumbai for staging and production, with deploys from CI | DevOps | 2 | T01, T03 | In progress |
| T61 | Spike: NestJS API on Vercel Functions in bom1, covering cold starts, Neon pooled connections with RLS session settings, and Socket.IO over Vercel WebSockets with the Redis adapter | Backend | 2 | T03, T04 | In progress |

### Weeks 3 to 4: Catalogue and outlets

Done when: A menu with modifiers and outlet overrides is served from cache.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T14 | Catalogue schema and admin CRUD: categories, items, modifier groups, modifiers, combos as items | Backend | 4 | T08 | Done |
| T15 | Item photos: Vercel Blob client upload (jpeg, png, webp, 5 MB), resized by Vercel Image Optimization | Backend | 1 | T03 | Done |
| T16 | Outlets: CRUD, hours, PostGIS zones, item overrides, findServingOutlet, isOpenAt, deliveryFee | Backend | 4 | T08 | Done |
| T17 | Maps adapter: geocode and distanceKm, Redis cache by outlet and geohash7 | Backend | 1.5 | T16 | Done |
| T18 | Menu cache: menu:{outletId} rebuild on menu.updated and stock.changed, version, ETag, Vercel CDN cache-tag purge; stock writes | Backend | 2.5 | T05, T14, T16 | Done |
| T19 | Admin app shell: Vite + React, staff login, brand and platform route groups, shared ui package | Frontend | 3 | T09, T13 | Done |
| T20 | Admin screens: menu editor, outlets, hours, zone polygon drawing on a map | Frontend | 5 | T19, T14, T16 | Done |

### Weeks 5 to 6: Pricing and the web store

Done when: A signed quote matches all 40 pricing test cases.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T21 | Pricing domain as a pure function: modifiers, coupon rules, packaging, zone fee, GST per line, rounding; 40-case table | Backend | 4 | T14, T16 | Done |
| T22 | POST /serviceability and POST /quotes with HMAC signature and 10 minute expiry | Backend | 2 | T21, T17 | Done |
| T23 | Store API: GET /brand, menu with ETag, PATCH /me, saved addresses | Backend | 2 | T18, T09 | Done |
| T24 | Web app (Next.js): brand theming by host, menu, cart, address with Places Autocomplete, OTP login | Frontend | 8 | T22, T23 | Not started |

### Weeks 7 to 8: Orders and payments

Done when: A paid test order reaches the console in under 5 seconds, and an auto-rejected order is refunded.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T25 | Orders schema, state machine domain, conditional-update transitions, order\_events | Backend | 4 | T05 | Done |
| T26 | PlaceOrder use case: idempotency, quote check, order number sequence, coupon hold, payment row | Backend | 2 | T25, T22, T06 | Done |
| T27 | PaymentProvider port, Razorpay adapter (Orders, Checkout verify, Route transfers) and fake provider | Backend | 4 | T11 | Done |
| T28 | Webhook inbox and /hooks/razorpay; markPaid; auto-refund when a payment lands on a cancelled order | Backend | 2 | T27, T26 | Done |
| T29 | Timers: pay, accept-alert, accept as BullMQ delayed jobs, plus the 1 minute sweeper | Backend | 2 | T25 | Done |
| T30 | Refunds: captured-amount guard, Refunds API call, processed and failed webhooks | Backend | 2.5 | T28 | Done |
| T31 | Realtime: Socket.IO on Vercel Functions WebSockets (/rt), Redis adapter for fan-out, rooms with token auth; clients reconnect when a connection hits the function time limit and replay over REST | Backend | 3 | T09 | Done |
| T32 | Outlet console API: inbox, accept, reject, outlet status, stock, daily summary | Backend | 2 | T25, T31 | Done |
| T33 | Web: Razorpay Checkout, COD, order status page, cancel | Frontend | 4 | T24, T28 | Not started |
| T34 | Console PWA: login, live inbox with sound alert, accept with prep time, reject, pause, stock toggles | Frontend | 6 | T32 | Done |

### Week 9: Delivery

Done when: A sandbox order is delivered end to end.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T35 | DeliveryProvider port, shared HTTP wrapper (timeouts, retries, circuit breaker), fake 3PL driven from platform admin | Backend | 3 | T12 | Done |
| T36 | First 3PL adapter with recorded sandbox contract tests | Backend | 3 | T35 | Blocked |
| T37 | Booking job, assign timer, applyDeliveryUpdate, 30 s poll, rider locations | Backend | 3 | T36, T29 | Done |
| T38 | Console: ready, handover, own rider; web: live tracking with rider position | Frontend | 4 | T37, T34, T33 | Done |

### Weeks 10 to 11: Fallback, notifications and coupons

Done when: The fallback partner books after a timeout, and push and SMS fire on every status.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T39 | Second 3PL adapter, partner fallback, delivery.exhausted banner and alert | Backend | 3 | T37 | Blocked. Fallback and banner done in T37/T38; second real adapter needs a partner account; outlet SMS comes with T40, support queue with T49 |
| T40 | Notifications: templates table, FCM per brand, SMS with DLT templates, email, IVR missed-order call | Backend | 4 | T05 | Done. Built behind fake push, SMS and call providers; needs FCM projects, an SMS provider with DLT templates, and an IVR vendor |
| T41 | CRM coupons: admin CRUD, redeem and release handlers, coupon stats | Backend | 2 | T21, T25 | Done |
| T42 | Customer stats, order history, reorder, ratings | Backend | 2 | T25 | Done |
| T43 | Admin: coupons, staff and roles screens | Frontend | 4 | T41, T19 | Done |

### Week 12: Marketing, reports and mobile

Done when: Reports match the order data for a test week.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T44 | Segments and campaigns: preview count, batches of 500, consent, quiet hours, SMS delivery receipts | Backend | 4 | T40, T42 | Done |
| T45 | Analytics tables, event handlers, 15 minute MV refresh, report endpoints with CSV | Backend | 4 | T25, T37 | Done. Reports read live tables under RLS; roll-up tables and the 15 min view wait until queries get slow |
| T46 | GST invoice PDF on delivery, per-outlet financial-year numbering | Backend | 2 | T25 | Done. PDF rendered on request from a stored snapshot; Indic names need a Unicode font |
| T47 | Admin: reports and campaign screens | Frontend | 5 | T44, T45 | Done |
| T48 | Mobile (Expo): per-brand builds from brands/\*.json, menu to tracking flow, push registration | Mobile | 8 | T33, T38, T40 | Done. Cash only and saved addresses for now; device builds need Expo, Apple, Google Play and Firebase accounts |

### Weeks 13 to 14: Hardening

Done when: The k6 load targets are met and every alert has been tested.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T49 | Platform admin: brands, domains through the Vercel Domains API, flags, stuck orders, force status, impersonation, dead-letter replay | Frontend | 5 | T19, T29 | Done. Stuck orders, force status, impersonation and failed-job retry in PR 36; domains and flags screens deferred |
| T50 | Settlement reconciliation job (06:00 IST) and report | Backend | 2 | T27 | Done. PR 37: job at 06:00 IST plus report on the admin Support page; Razorpay call untested until there is an account |
| T51 | Load test with k6: 300 orders a minute and 3,000 menu reads a second for 30 minutes | Backend | 3 | T37 | In progress. PR 38: k6 script and manual Actions workflow, passes at 10% scale locally; the 30-minute staging run needs a DEMO\_OTP secret and STORE\_RATE\_LIMIT raised for the run |
| T52 | Security: OWASP ZAP in CI, third-party pen test and fixes, DPDP export and delete | Backend | 4 | T09 | In progress. PR 39: DPDP export and delete; ZAP active scan in CI (815 URLs, no injection findings, 2 missing-header warnings). Third-party pen test needs a vendor |
| T53 | Metrics, Grafana dashboards, the alert list in section 8.6, runbooks | DevOps | 3 | T07 | Done. PR 40: /v1/metrics, 8 alert rules with promtool tests, Grafana dashboard, runbooks. Connecting Grafana Cloud needs a METRICS\_TOKEN and Rocky's Grafana account (ops/README.md) |
| T54 | Console offline handling and reconnect replay | Frontend | 2 | T34 | Done. PR 41: offline banner, actions disabled offline, cached inbox, REST replay on reconnect |
| T55 | End-to-end suites: Playwright for web and console, Maestro for mobile | QA | 4 | T38, T48 | Done. Playwright web→console order flow and admin checks run in CI (PR 42). Maestro mobile flow written, not run yet. |
| T56 | Production on Vercel: production projects and domains, promote-from-preview flow, Neon point-in-time restore, worker host production service | DevOps | 2 | T03 | In progress. Code merged (PR 43): Terraform in infra/production, Deploy production workflow, nightly encrypted backups, restore runbook. Waiting on owner to run terraform apply with Vercel, Neon and Upstash credentials. |

### Weeks 15 to 16: Pilot

Done when: Two to three pilot brands are live on web.

| ID | Task | Area | Estimate (dev-days) | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| T57 | Onboard pilot brands: menus, zones, Razorpay linked accounts, staff, QR codes | Ops | 5 | T56 | Not started |
| T58 | App Store and Play Store submissions for pilot brands | Mobile | 3 | T48 | Not started |
| T59 | Pilot support rota and stuck-order queue triage | All | 5 | T57 | Not started |

## Open questions and risks

Twelve questions from the design documents are still open; four of them block tasks in the first eight weeks, so they need answers before week 3.

| Question | Blocks | Needed by |
| --- | --- | --- |
| Which payment gateway, and does Razorpay Route handle our platform fee and refund reversal? | T11, T27, T30, T50 | Week 2 |
| Which two delivery partners in the launch city, and who pays them: the restaurant, or a wallet we run? | T12, T35 to T39 | Week 2 |
| Is GST on the delivery fee charged by the restaurant, the 3PL, or nobody? | T21, T46 | Week 5 |
| Are scheduled orders paid when placed or at the slot? | T25, T29 | Week 7 |
| What accept and rider-assign timeouts should pilots use? Defaults are 180 s and 300 s. | T29, T37 (config only) | Week 7 |
| How large a refund can platform support give without brand approval? Placeholder is ₹2,000. | T30, T49 | Week 8 |
| Who answers customer support calls in the pilot: the restaurant, us, or both? | T59 | Week 8 |
| Do pilot kitchens need printed tickets (KOT) from the tablet? Adds about 4 dev-days of printer work. | T34 | Week 8 |
| Do native apps ship at pilot launch, or web first? | T48, T58 | Week 10 |
| Custom domain per brand from day one, or a subdomain first? | T08, T57 | Week 13 |
| Which POS integration follows Petpooja? | After MVP | After MVP |
| Should customer accounts be shared across brands later? The schema assumes per brand. | None in MVP | After MVP |

**Risks**

- **Vendor spikes fail.** If Route cannot split fees or 3PL sandboxes are poor, weeks 7 to 11 slip. Fallback: Cashfree behind the same PaymentProvider port, and own-rider mode so pilots can go live with one partner.
- **Backend is the critical path.** About 108 of the 193 dev-days are backend work. With two backend engineers that is roughly 54 days each in a 80-day window, which leaves little room for review and bugs. Fallback: move segments and campaigns (T44, T47) after the pilot.
- **Vercel limits on real-time and the API.** WebSocket connections close at the function time limit and each is pinned to one instance, so a console that misses its reconnect misses order alerts. The week 1 spike (T61) must prove reconnect and replay; fallback: move Socket.IO onto the worker host.
- **DLT and app store approvals take time.** SMS templates need DLT registration and store reviews can take a week. Start both in week 8, not when the code is ready.
- **Estimates are unsized.** They come from the LLD, not from the team. Size them in the first planning session and adjust the phase dates.
