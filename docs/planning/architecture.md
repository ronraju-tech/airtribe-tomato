# Restaurant Airtribe MVP: HLD and solution architecture

Dec 19, 2026 · Rocky · Status: Draft v0.1

## 1. Purpose and MVP goals

This document is the high-level design (HLD) and solution architecture for the MVP of the direct ordering platform described in the [PRD](prd.md). It explains what we build first, how the parts fit together, which technologies we use and why, and what we deliberately leave for later.

**The problem in one line:** small and medium restaurants in India pay aggregators 18 to 35% per order and do not own their customers. The MVP gives each restaurant brand its own branded ordering channel, with delivery booked automatically from third-party logistics (3PL) partners.

**Architecture goals for the MVP**

1. **One platform, many brands.** A single multi-tenant codebase serves every restaurant. A new brand is configuration (logo, colours, menu, outlets, rules), not a new deployment.
2. **Close the full order loop.** Browse, order, pay, accept in the outlet, book a rider, track, deliver, refund. Every step must work end to end before anything else is added.
3. **Small team, low running cost.** A team of 4 to 6 engineers should be able to build, run and support it. We prefer managed services and a modular monolith over microservices.
4. **Room to grow.** Clear module boundaries, an event log and a provider-adapter pattern so later phases (loyalty tiers, WhatsApp ordering, POS sync, ONDC) plug in without a rewrite.

**Architecture success measures (MVP launch)**

| Measure | Target |
| --- | --- |
| Order placement API availability | 99.9% per month |
| Menu load time (p95, 4G) | under 2 seconds |
| Order reaches outlet console after payment | under 5 seconds (p95) |
| Rider booking request sent after outlet accepts | under 10 seconds (p95) |
| Onboard a new brand (config only, web ordering) | under 1 working day |
| Infrastructure cost at 10 brands, about 1,500 orders a day | under ₹1.5 lakh a month (estimate) |

The last two rows are estimates to confirm during the build.

## 2. MVP scope

The MVP matches **Phase 1: Launch** in the PRD (months 0 to 4). Its gate is 10 paying restaurants, at least 3 of them chains, with direct orders at 10% of their delivery volume. Everything in scope serves that gate.

**In scope**

| Area | MVP capability |
| --- | --- |
| Customer ordering | Branded web ordering site (mobile-first PWA) for every tier; white-label Android and iOS apps from one shared codebase for Growth and Chain tiers |
| Menu | Categories, items with photos, modifiers and add-ons, combos, outlet-level prices, stock-out toggles |
| Outlet selection | Pick the nearest serviceable outlet from the delivery address, using a polygon zone per outlet |
| Order types | Delivery, takeaway, scheduled orders (same day and next day) |
| Payments | UPI, cards, wallets and netbanking through one payment gateway; cash on delivery as a per-outlet switch; full and partial refunds |
| Delivery | Automatic rider booking with one or two 3PL partners, simple fallback to the second partner, the brand’s own riders as a manual option |
| Tracking | Order status timeline plus rider location from the 3PL partner |
| Outlet console | Web app on a tablet: order inbox with sound alerts, accept or reject, prep timer, mark ready, stock-out toggles, outlet open and close |
| Brand admin | Central menu, outlet setup, delivery zones and fees, coupons, staff users and roles, brand theme |
| CRM and marketing (basic) | Customer list with order history, coupons, push notifications and SMS to simple segments, QR codes for in-store and packaging |
| Analytics (basic) | Sales by outlet, day, hour and dish; repeat rate; coupon results; 3PL assignment and delivery times |
| Platform admin | Internal console for our team to onboard brands, manage plans, view orders and handle support |

**Out of scope for the MVP** (planned for later phases in the PRD)

- Loyalty points and tiers, referral programme, automated win-back journeys (Phase 2)
- WhatsApp ordering and WhatsApp campaigns (Phase 2)
- Rules-based multi-3PL routing by price, ETA and reliability; the MVP has a fixed primary and a fallback partner per outlet (Phase 2)
- Two-way POS integration such as Petpooja; the MVP pushes accepted orders to the console only, with POS sync built straight after launch for the first Chain clients
- Aggregator order sync, ONDC listing, dine-in QR ordering, reservations, gift cards, subscriptions (Phases 3 and 4)
- Running our own rider fleet, replacing a POS or kitchen display system, a multi-restaurant marketplace app, custom builds per client (PRD non-goals)

**Users of the system**

| User | Uses | Main jobs |
| --- | --- | --- |
| End customer | Brand web site or app | Order, pay, track, reorder |
| Outlet staff and manager | Outlet console on a tablet | Accept, prepare, hand over to rider, toggle stock |
| Brand owner and marketing lead | Brand admin | Menu, outlets, coupons, campaigns, reports |
| Our operations and support team | Platform admin | Onboard brands, resolve order and payment issues |
| 3PL partner systems | Webhooks and APIs | Accept bookings, send rider status and location |

## 3. Requirements

### Functional requirements

| ID | Requirement |
| --- | --- |
| F1 | A customer can browse a brand’s menu for the outlet that serves their address, with live stock and outlet hours |
| F2 | A customer can sign in with a phone number and one-time password (OTP), save addresses and reorder a past order |
| F3 | A customer can place a delivery, takeaway or scheduled order, apply a coupon and pay online or by cash on delivery |
| F4 | Prices, taxes (GST), packaging charges and delivery fees are calculated on the server, never trusted from the client |
| F5 | A paid order appears in the outlet console within seconds, with a sound alert, and the outlet can accept or reject it |
| F6 | An order not accepted within a set time (default 3 minutes) is escalated and then auto-rejected with a full refund |
| F7 | On acceptance, a rider is booked from the outlet’s primary 3PL partner; if no rider is assigned within a set time, the booking moves to the fallback partner |
| F8 | The customer sees each status change (accepted, preparing, rider assigned, picked up, delivered) and the rider’s location |
| F9 | Staff can mark items out of stock and pause the outlet; the change shows to customers within a minute |
| F10 | Brand admins manage the menu once and override prices or availability per outlet |
| F11 | Brand admins create coupons (flat, percentage, free delivery) with limits per user, dates and minimum order value |
| F12 | Brand admins send push and SMS campaigns to segments built from order history (for example, ordered 3+ times, none in 30 days) |
| F13 | Refunds (full or partial) can be issued from the brand admin or the platform admin, and flow back through the payment gateway |
| F14 | Reports show sales, orders, dishes, repeat rate, coupon use and 3PL performance per outlet and per day |
| F15 | Our team can onboard a brand, configure its plan and theme, and generate its web site without engineering work |

### Non-functional requirements

| Area | Requirement |
| --- | --- |
| Availability | 99.9% monthly for ordering, payment and outlet console; analytics may lag or go down without blocking orders |
| Performance | Menu API p95 under 300 ms at the server; order placement p95 under 800 ms excluding the payment gateway |
| Load (MVP) | Plan for 50 brands, 300 outlets and a peak of 30 orders a minute across the platform, with 10x headroom without redesign |
| Data isolation | No brand can ever see another brand’s customers, orders or reports |
| Data correctness | An order is never lost or charged twice; every state change is recorded and replayable |
| Security | OWASP top 10 covered; no card data stored by us (gateway hosted checkout and tokens only) |
| Privacy | India’s Digital Personal Data Protection (DPDP) Act 2023: consent for marketing, data access and deletion requests, data kept in India |
| Observability | Every order traceable end to end across app, API, gateway and 3PL calls |
| Operability | Deploys several times a day with no downtime; rollback in under 10 minutes |
| Cost | Managed services sized for the MVP, scaling with use rather than fixed big clusters |

## 4. Assumptions and constraints

**Assumptions** (to confirm; each one changes the design if wrong)

- Launch is in India only, in one or two cities, with prices in rupees and GST on food.
- The restaurant is the merchant of record. Payments settle to the restaurant’s own gateway sub-account through split settlement, and our platform fee is deducted at settlement. This keeps us out of holding customer money (no payment aggregator licence needed for us).
- At least one 3PL partner (for example Shadowfax, Porter, Borzo or Rapido) gives us API access for booking, status webhooks and rider location in our launch cities.
- The restaurant pays the 3PL partner through us: we hold a prepaid partner wallet per brand, or the partner bills us and we bill the brand monthly. The commercial model is still open.
- Outlets have a tablet or phone with a stable internet connection and keep the console open during service hours.
- The team is 4 to 6 engineers, one designer and one product owner, with experience in TypeScript and one cloud.
- App store publishing happens under each brand’s own developer accounts for Growth and Chain tiers, which we manage for them.

**Constraints**

- Time: Phase 1 must ship within about 4 months, so we use proven managed services and avoid building anything a vendor already offers well.
- Budget: infrastructure must stay small at 10 to 50 brands; no always-on large clusters.
- Regulation: personal data stored in an Indian cloud region (DPDP Act and payment data norms); GST invoices for every order; FSSAI licence number shown per outlet.
- App stores: white-label apps must have enough brand-specific content to pass Apple’s rules on template apps; every brand gets its own listing, not a shared container app.

## 5. High-level architecture

**Every brand runs on one modular platform in AWS Mumbai**

```mermaid
flowchart TB
  web["Customer web<br/>Next.js PWA, all brands"] --> edge
  apps["Customer apps<br/>One app per brand"] --> edge
  console["Outlet console<br/>Tablet PWA, real time"] --> edge
  admin["Admin consoles<br/>Brand and platform"] --> edge
  edge["CDN, firewall and load balancer: REST and WebSocket"] --> core
  subgraph core["Core platform: modular monolith on ECS Fargate (api and worker)"]
    identity["Identity + tenant<br/>OTP login, roles, RLS"]
    menu["Menu + outlets<br/>Zones, stock, prices"]
    pricing["Cart + pricing<br/>Signed quotes, GST"]
    orders["<b>Orders</b><br/>State machine, timers"]
    payments["Payments<br/>Gateway, refunds"]
    delivery["Delivery (3PL)<br/>Adapters, fallback"]
    crm["CRM + notify<br/>Coupons, push, SMS"]
    analytics["Analytics<br/>Reports, 3PL stats"]
    events["Outbox events feed job workers and the real-time hub"]
  end
  core -->|SQL, cache, files| data
  core -->|API calls and webhooks| ext
  subgraph data["Data stores (managed)"]
    pg["PostgreSQL<br/>PostGIS, RLS"]
    replica["Read replica<br/>Reports"]
    redis["Redis<br/>Cache and job queue"]
    s3["Object storage<br/>Photos, invoices"]
  end
  subgraph ext["External services"]
    pay["Payment gateway<br/>UPI, cards, refunds"]
    tpl["3PL partners<br/>Riders, tracking"]
    maps["Maps<br/>Geocode, distance"]
    msg["FCM + SMS<br/>Push, OTP, offers"]
  end
  style orders stroke-width:3px
```

Four client apps talk to one backend through a CDN, firewall and load balancer. The backend is a single modular service, run as an `api` process and a `worker` process from the same code. The Orders module (highlighted) is the source of truth for every order; other modules react to its events through a transactional outbox, which keeps payments, rider booking, notifications and reports in step without losing updates. All data stays in AWS Mumbai. External services are reached only through adapters, so a payment gateway or 3PL partner can be swapped without touching business logic.

**Key architecture decisions**

| Decision | Choice | Main reason |
| --- | --- | --- |
| Service shape | Modular monolith, not microservices | A small team ships faster and runs fewer moving parts; module lines are drawn so services can split out later |
| Tenancy | Shared database, `brand_id` on every row, row-level security | Cheapest to run at 10 to 300 brands while keeping isolation enforced by the database |
| Customer channels | One web app and one mobile codebase, branded by configuration | Keeps the one-codebase promise in the PRD |
| Side effects | Transactional outbox and background workers | No lost or duplicate rider bookings, refunds or messages |
| Vendors | Adapter per provider behind a stable interface | Multi-3PL routing and new gateways in later phases need no rewrite |
| Hosting | Managed AWS services in Mumbai | Data stays in India; little to operate |

## 6. Components and responsibilities

The backend is a **modular monolith**: one deployable service, split into modules with their own tables and a clear internal API. Modules talk to each other through function calls for reads and through domain events for side effects. Any module can later move out into its own service if load or team size demands it; for the MVP this keeps deploys, debugging and cost simple.

### Client applications

| Component | Responsibility |
| --- | --- |
| Customer web ordering (PWA) | One Next.js app serving every brand. The brand is resolved from the domain (custom domain or `brand.ourplatform.in`), and theme, menu and settings load from the Tenant module. Server-side rendering for fast first load and search visibility. |
| Customer mobile app | One React Native (Expo) codebase. A build pipeline injects each brand’s name, icons, colours, bundle ID and keys to produce a separate store app per brand. Over-the-air updates for content and fixes. |
| Outlet console | Web app installed on a tablet as a PWA. Real-time order inbox over WebSocket, loud repeating alert until acted on, works on cheap Android tablets. Falls back to polling and an SMS alert if the connection drops. |
| Brand admin | Web app for owners and marketers: menu, outlets, zones, coupons, campaigns, reports, staff. |
| Platform admin | Internal web app for our team: onboarding, plans, support tools, order and payment lookup, impersonation with audit log. |

### Backend modules

| Module | Owns | Key responsibilities |
| --- | --- | --- |
| Identity and access | Users, sessions, roles | Customer phone OTP login; staff email or phone login; roles (platform admin, brand owner, brand manager, outlet staff); tenant-scoped JWTs |
| Tenant and configuration | Brands, plans, themes, domains, feature flags | Resolves the brand per request; holds plan limits and per-brand settings |
| Catalogue | Menus, categories, items, modifiers, outlet overrides, stock | Central menu with outlet price and availability overrides; publishes a cached, denormalised menu per outlet |
| Outlet and serviceability | Outlets, hours, delivery zones, fees | Finds the serving outlet for an address (point in polygon); calculates delivery fee; open, closed and paused states |
| Cart and pricing | Carts, price quotes | Server-side price, tax, packaging, delivery fee and coupon calculation; issues a signed quote valid for a few minutes |
| Orders | Orders, order items, status history | Order state machine (section 8); idempotent creation; timers for acceptance and escalation; source of truth for order state |
| Payments | Payment intents, transactions, refunds, settlements | Creates gateway orders, verifies signatures and webhooks, reconciles daily, issues refunds, records split settlement |
| Delivery (3PL) | Delivery jobs, partner configs, rider events | Adapter per 3PL partner behind one interface; books, cancels, tracks; fallback to a second partner on timeout; manual own-rider mode |
| Notifications | Templates, messages, device tokens | Push (FCM, APNs through FCM), SMS (DLT-registered templates), email; transactional and campaign sends with rate limits |
| CRM and marketing | Customer profiles per brand, segments, coupons, campaigns | Builds segments from order history; schedules campaigns; tracks coupon redemptions and campaign attribution |
| Analytics | Reporting tables | Consumes order and delivery events into reporting tables; serves dashboards; exports CSV |
| Audit | Audit log | Append-only record of admin and staff actions such as refunds, price changes and impersonation |

### Cross-cutting

- **API gateway layer:** a load balancer with web application firewall in front of the API; rate limits per IP and per tenant.
- **Event bus:** domain events written to an outbox table in the same transaction as the change, then published to a queue. This gives reliable side effects (notify, book rider, update analytics) without losing events.
- **Job runner:** background workers on the same codebase for timers, retries, webhooks, campaign sends and reconciliation.
- **Real-time hub:** WebSocket connections for the outlet console and customer tracking, fed by order and delivery events.

## 7. Data model and storage

### Multi-tenancy

All brands share one PostgreSQL database. Every tenant-owned table carries a `brand_id` column, and PostgreSQL row-level security (RLS) enforces that a request can only read and write rows for its own brand. The application sets the brand on each database session from the verified token, so a missed filter in code still cannot leak data. A brand that later needs isolation (a large Chain client) can move to its own database without code changes.

A customer is stored once per brand. The same phone number ordering from two of our brands creates two separate customer records, because each brand owns its own customer relationship and marketing consent.

### Core entities

| Entity | Key fields | Notes |
| --- | --- | --- |
| Brand | id, name, plan, theme, domains, gateway sub-account, settings | The tenant |
| Outlet | id, brand\_id, address, geo point, hours, FSSAI no., GSTIN, status, 3PL config | One per physical kitchen |
| DeliveryZone | id, outlet\_id, polygon, fee rule, min order | PostGIS polygon |
| MenuItem | id, brand\_id, category, name, base price, tax class, photos, tags | Brand-level master |
| ModifierGroup, Modifier | id, item links, min and max picks, price | Sizes, add-ons, combos |
| OutletItem | outlet\_id, item\_id, price override, in\_stock | Per-outlet overrides |
| Customer | id, brand\_id, phone, name, marketing consent, created\_at | Unique on brand and phone |
| Address | id, customer\_id, label, text, geo point | Saved addresses |
| Order | id, brand\_id, outlet\_id, customer\_id, type, status, totals, quote snapshot, scheduled\_for, idempotency key | Prices frozen at order time |
| OrderItem | order\_id, item snapshot, modifiers, qty, line total | Snapshot, not a live reference |
| OrderEvent | order\_id, from, to, actor, reason, at | Full status history |
| Payment | id, order\_id, gateway ref, method, amount, status | One order can have retries |
| Refund | id, payment\_id, amount, reason, status, actor | Partial or full |
| DeliveryJob | id, order\_id, partner, partner ref, status, fee, rider name and phone, ETA | One active job per order; history kept |
| Coupon, Redemption | code, rules, limits; order and customer links |  |
| Campaign, Segment | rules, channel, schedule, stats |  |
| DeviceToken | customer\_id, platform, token | Push |
| OutboxEvent | id, type, payload, published\_at | Transactional outbox |
| AuditLog | actor, action, target, before and after, at | Append only |

### Storage choices

| Store | Used for | Why |
| --- | --- | --- |
| PostgreSQL 16 (managed) with PostGIS | All transactional data, zones, outbox | One reliable store; RLS for tenancy; PostGIS for serviceability; enough for analytics at MVP volume |
| Redis (managed) | Menu cache per outlet, sessions, OTP and rate limits, WebSocket fan-out, job queue | Fast reads for menus; simple queueing |
| Object storage (S3 compatible) | Menu photos, brand assets, exports, invoices | Served through a CDN with image resizing |
| Read replica | Analytics queries and reports | Keeps reports off the primary |

At MVP volume, analytics runs as materialised reporting tables on the read replica, refreshed every few minutes from events. A separate warehouse (for example BigQuery or ClickHouse) is a Phase 2 decision, once cohort and campaign analysis outgrows Postgres.

Retention: orders and invoices kept for 8 years for tax; marketing data deleted on request; raw rider location kept 30 days.

## 8. Key flows

### Delivery order lifecycle

**A late rider moves to the next partner; an unaccepted order is refunded**

```mermaid
flowchart LR
  paid[Order paid] --> accepts{Outlet accepts?}
  accepts -->|yes| book[Book primary 3PL]
  accepts -->|no, or 3 min timeout| reject[Reject and refund]
  book --> rider{Rider assigned?}
  rider -->|yes| prep[Prepare, hand over]
  rider -->|no rider in time| fallback[Fallback partner]
  fallback -->|try next partner| book
  prep --> out[Out for delivery] --> delivered[Delivered]
```

The Orders module runs this as a state machine. Each state has a timer, and every change is written to `OrderEvent` and published as an event that drives the outlet console, customer updates, notifications and reports.

| State | Entered when | Timer and action on timeout |
| --- | --- | --- |
| `PENDING_PAYMENT` | Customer confirms a quote | 15 minutes, then cancel and release coupon |
| `PLACED` | Gateway confirms payment (webhook or verified callback), or cash on delivery chosen | 3 minutes for the outlet to accept; alert at 90 seconds, then auto-reject with full refund |
| `ACCEPTED` | Outlet accepts and sets prep time | Rider booking starts at once, or at prep time minus partner pickup ETA |
| `RIDER_ASSIGNED` | 3PL confirms a rider | If not assigned within the outlet’s limit (default 5 minutes), cancel and book the fallback partner; after the last partner, alert the outlet to use its own rider |
| `READY` | Staff mark the order ready | Alert support if not picked up within 15 minutes |
| `PICKED_UP` | 3PL reports pickup | Rider location shown to the customer |
| `DELIVERED` | 3PL reports delivery | Ask for a rating; update customer profile and reports |
| `CANCELLED`, `REJECTED` | Customer before acceptance, outlet, support or a timeout | Refund issued automatically and rider booking cancelled |

Takeaway orders skip the rider states and go from `READY` to `COMPLETED` when collected. Scheduled orders wait in `PLACED` with the acceptance timer starting a set time before the slot.

### Place and pay

1. The app resolves the outlet from the address (`/serviceability`), loads the cached menu and builds a cart.
2. `POST /quotes` recalculates every price, tax, fee and coupon on the server and returns a signed quote valid for 10 minutes.
3. `POST /orders` with an idempotency key creates the order in `PENDING_PAYMENT` and a gateway order for the exact amount.
4. The app opens the gateway checkout (UPI intent, card or wallet). The gateway calls our webhook; we verify the signature and amount, mark the payment captured and move the order to `PLACED`.
5. The outbox publishes `order.placed`. The real-time hub pushes it to the outlet console; Notifications sends the customer a confirmation.

### Outlet fulfilment and rider booking

1. The console rings until a staff member accepts or rejects. Accept sets the prep time.
2. `order.accepted` triggers the Delivery module, which asks the outlet’s primary partner adapter for a booking with pickup and drop details.
3. Partner webhooks (with polling every 30 seconds as a backup) update `DeliveryJob`: assigned, at pickup, picked up, delivered, or failed.
4. On a timeout or failure, Delivery cancels the job and books the fallback partner. Every attempt is kept for the 3PL performance report.

### Refunds

A refund is created from the console, brand admin, platform admin or automatically on rejection. It calls the gateway refunds API, waits for the gateway webhook to confirm, and reverses the platform fee in the next settlement. Partial refunds are allowed up to the captured amount.

### Menu change

A brand admin edits the central menu or an outlet override. The Catalogue module saves it, rebuilds the cached menu for affected outlets and publishes `menu.updated`. Stock-out toggles from the console follow the same path and reach customers within a minute.

## 9. APIs and integrations

### API style

- REST over HTTPS with JSON, described in OpenAPI 3.1; typed clients generated for web, mobile and admin apps.
- Versioned path (`/v1`). Separate route groups per audience: `/v1/store` (customers, public plus customer token), `/v1/outlet` (console), `/v1/admin` (brand admin), `/v1/platform` (our team), `/v1/hooks` (partner webhooks).
- Every write that creates money movement or an order takes an `Idempotency-Key` header.
- WebSocket channel per outlet (`outlet:{id}`) and per order (`order:{id}`) for live updates; events carry only IDs and status, and clients fetch details over REST.

**Main customer endpoints (illustrative)**

| Method and path | Purpose |
| --- | --- |
| `GET /v1/store/brand` | Theme, settings and outlets for the brand on this domain |
| `POST /v1/store/serviceability` | Address or location in, serving outlet and delivery fee out |
| `GET /v1/store/outlets/{id}/menu` | Cached menu with prices and stock for that outlet |
| `POST /v1/store/quotes` | Cart in, signed price quote out (taxes, fees, coupon) |
| `POST /v1/store/orders` | Quote and payment method in, order and gateway order out |
| `GET /v1/store/orders/{id}` | Order status, timeline and rider info |
| `POST /v1/auth/otp`, `/v1/auth/verify` | Phone login |

### External integrations

| Integration | MVP choice (to confirm) | How we integrate |
| --- | --- | --- |
| Payment gateway | Razorpay, with Route for split settlement to each restaurant; Cashfree as the alternative | Hosted checkout and SDKs, signed webhooks, refunds API, daily settlement reconciliation |
| 3PL delivery | One primary and one fallback partner per city from Shadowfax, Porter, Borzo or Rapido, chosen on API quality and peak reliability | One `DeliveryProvider` interface (quote, book, cancel, status, track); one adapter per partner; status by webhook with polling as backup |
| Maps and geocoding | Google Maps Platform (places autocomplete, geocoding, distance); Ola Maps as a cheaper option | Called from the server for serviceability and fees; client SDK for the address picker |
| Push notifications | Firebase Cloud Messaging for Android, iOS and web | Device tokens per brand app; one Firebase project per brand app |
| SMS | A DLT-registered Indian SMS provider (for example MSG91 or Gupshup) | OTP and transactional templates registered under each brand’s sender ID or our shared one |
| Email | Amazon SES | Invoices, admin alerts |
| POS (fast follow) | Petpooja first, through its partner API | Push accepted orders and pull menu and stock; not in the MVP |

Every external call goes through an adapter with timeouts, retries with backoff, a circuit breaker and a structured log of request and response (without personal data), so we can swap or add vendors without touching business logic.

## 10. Technology stack

The guiding rule: one language across the stack, managed services wherever possible, and nothing the team must operate at 2 a.m. that a vendor can run for us.

| Layer | Choice | Why | Alternative considered |
| --- | --- | --- | --- |
| Language | TypeScript everywhere | One language for web, mobile and backend; shared types and validation schemas | Kotlin or Go backend: faster, but splits the team |
| Backend framework | NestJS on Node.js 22 LTS | Built-in modules and dependency injection fit a modular monolith; mature ecosystem | Fastify alone: lighter, less structure |
| ORM and migrations | Prisma or Drizzle, with SQL migrations in Git | Typed queries; RLS set per transaction | TypeORM |
| Database | Amazon RDS for PostgreSQL 16 with PostGIS, Multi-AZ | Reliable, RLS, geo queries, managed backups | Aurora Serverless v2: worth it at higher scale |
| Cache and queue | Amazon ElastiCache for Redis, BullMQ for jobs | Simple jobs, delays and retries for timers | SQS: add when we need cross-service queues |
| Customer web | Next.js (App Router) with server-side rendering | Fast first load on mobile, SEO for brand sites, one app for all brands | Remix |
| Mobile apps | React Native with Expo and EAS Build | One codebase, per-brand builds from config, over-the-air updates | Flutter: good, but a second language |
| Admin and console | React with Vite, shared component library | Fast to build; console runs as an installable PWA |  |
| Real time | Socket.IO with the Redis adapter | Rooms per outlet and order; reconnection built in | Managed (Ably, Pusher): fewer ops, more cost |
| Search | Postgres full-text search on the menu | A menu has at most a few hundred items | OpenSearch: not needed |
| Infrastructure as code | Terraform | Repeatable environments | AWS CDK |
| Cloud | AWS, Mumbai region (ap-south-1) | Data in India, mature managed services, Indian billing | Google Cloud Mumbai; Azure Pune |

These are recommendations for the team to confirm in a short spike in week 1. The architecture does not depend on any one of them except PostgreSQL.

## 11. Deployment, environments and CI/CD

### Runtime layout (AWS Mumbai)

- **Edge:** Amazon CloudFront CDN for web apps, images and brand assets; AWS WAF for basic attack and bot protection; Route 53 for DNS, with automatic TLS certificates for brand custom domains.
- **Compute:** containers on Amazon ECS with Fargate across two availability zones. Two services from the same image: `api` (HTTP and WebSocket, behind an Application Load Balancer) and `worker` (jobs, webhooks, timers). Auto-scaling on CPU and queue depth, minimum two tasks each.
- **Web apps:** the Next.js customer site runs as a third container service (or on Vercel if the team prefers); admin and console are static builds on S3 and CloudFront.
- **Data:** RDS PostgreSQL Multi-AZ with one read replica, ElastiCache Redis with a replica, S3 for files. All inside private subnets; only the load balancer is public.
- **Secrets:** AWS Secrets Manager for gateway keys, 3PL keys and database credentials, rotated, never in code.

### Environments

| Environment | Purpose | Data |
| --- | --- | --- |
| Local | Developer machines with Docker Compose | Seed data |
| Staging | Every merge to main deploys here; partner sandboxes (gateway test mode, 3PL sandbox) | Synthetic brands |
| Production | Live brands | Real data, backups with point-in-time recovery (35 days) |

A short-lived preview environment per pull request for web apps is a nice-to-have, not required for the MVP.

### CI/CD

- GitHub repository as a monorepo (backend, web, console, admin, mobile, shared packages).
- GitHub Actions: lint, type check, unit tests, integration tests against Postgres and Redis in containers, OpenAPI contract check, container build and image scan.
- Deploy to staging automatically; production by a one-click approval, rolling deploy with health checks and automatic rollback on failed checks.
- Database migrations are backward compatible (expand, then contract) so code and schema can deploy separately.
- Mobile: EAS Build makes one build per brand from a brand config file; store submission is automated, but each release is reviewed by a person. Over-the-air updates for JavaScript-only changes.

### Rough monthly infrastructure cost at MVP scale

At 10 to 50 brands and a few thousand orders a day, the AWS bill should land around **₹60,000 to ₹1.2 lakh a month**: database and replica are the largest item, then compute, Redis, CDN and logs. Per-use vendor costs (SMS, maps, gateway fees, 3PL) are pass-through or priced into plans and are not counted here. This is an estimate from typical small-instance sizes and should be checked with the AWS pricing calculator once sizes are fixed.

## 12. Security, privacy and compliance

| Concern | Control |
| --- | --- |
| Tenant isolation | `brand_id` on every tenant table, enforced by PostgreSQL row-level security; automated tests that try cross-brand reads on every endpoint |
| Authentication | Customer phone OTP with rate limits and device binding; staff login with password and OTP, short-lived access tokens and rotating refresh tokens |
| Authorisation | Role-based access per brand and per outlet; outlet staff see only their outlet; platform impersonation is logged and time-limited |
| Payments | No card data touches our servers: gateway hosted checkout and SDKs only, which keeps PCI DSS scope minimal; every webhook signature verified; amounts always taken from our server-side order, never the client |
| Price tampering | Prices, discounts and fees computed on the server and frozen in a signed quote |
| Partner webhooks | Signature or shared-secret checks, IP allow lists where partners publish them, replay protection with event IDs |
| Data protection | TLS 1.2+ everywhere; encryption at rest for database, cache and storage; phone numbers masked in console and logs; customer and rider phone numbers bridged through masked calling where the 3PL offers it |
| DPDP Act 2023 | Clear consent for marketing per brand, separate from the order; customer data export and delete on request; data kept in India; a data processing agreement with each restaurant (they are the data fiduciary, we are the processor) |
| Messaging rules | SMS templates registered on DLT; promotional messages only to opted-in customers and outside quiet hours |
| Tax and food rules | GST invoice per order with the outlet’s GSTIN; FSSAI licence shown per outlet; e-invoicing handled when a brand crosses the threshold |
| Application security | OWASP top 10 checks in review; dependency and image scanning in CI; WAF rules; secrets in Secrets Manager; a third-party penetration test before the first paying brand goes live |
| Access to production | Least-privilege IAM roles, SSO with MFA for the team, no shared accounts, audited access to the database |

The split between the restaurant as data fiduciary and us as processor, and the payment flow through gateway sub-accounts, both need legal review before launch.

## 13. Observability, reliability and scaling

### Observability

- **Tracing and logs:** OpenTelemetry in the API, workers and web server, with a trace ID that follows an order through app, API, gateway and 3PL calls. Structured JSON logs with brand, outlet and order IDs, and no personal data.
- **Metrics and dashboards:** request rates, errors and latency per route; queue depth; WebSocket connections; and business metrics that page a person: orders a minute, payment success rate, outlet acceptance time, rider assignment time, 3PL failure rate per partner.
- **Tooling:** a managed tool (Grafana Cloud, or Datadog if budget allows) plus Sentry for app and front-end errors.
- **Alerts:** payment success below normal, any order stuck in one state past its timer, a 3PL partner error spike, outlet console offline during open hours (alert the brand by SMS too).

### Reliability patterns

| Risk | Pattern |
| --- | --- |
| Lost or double orders | Idempotency keys on order and payment creation; transactional outbox for every side effect |
| Gateway webhook missed | Webhook plus status polling plus a nightly reconciliation job against settlement reports |
| 3PL partner down or slow | Timeouts and circuit breaker per partner; automatic switch to the fallback partner; manual own-rider option in the console |
| Outlet tablet offline | Console reconnects and replays missed events; unaccepted orders trigger SMS and a phone call alert to the outlet manager |
| Stuck orders | A state timer for each status; a support queue in the platform admin for anything past its limit |
| Bad deploy | Rolling deploy with health checks, automatic rollback, feature flags per brand for risky changes |
| Region or database failure | Multi-AZ database and compute; daily snapshots plus point-in-time recovery; recovery point objective 5 minutes, recovery time objective 1 hour |

### Scaling path

The MVP design comfortably handles the 50-brand target. Order traffic for one brand is small; the hard peaks are lunch and dinner, and the hot paths (menu reads and order status) are cached or pushed over WebSocket.

1. **Up to about 300 brands:** scale containers horizontally, upsize the database, add read replicas, and move analytics to a warehouse.
2. **Beyond that:** split out the first services along existing module lines, most likely Notifications and campaigns (bursty), Delivery (partner-heavy) and Analytics. Move the event bus from Redis to a managed queue or Kafka.
3. **Large Chain clients:** give them a dedicated database through the same tenant routing.

## 14. Risks, open questions and delivery plan

### Technical risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| 3PL API quality varies (sandbox gaps, flaky webhooks, weak tracking) | Late riders, stuck orders, unhappy customers | Pick partners on a hands-on API trial in week 1; adapter layer; polling backup; fallback partner; own-rider mode |
| Split settlement and refunds are complex | Money errors erode restaurant trust | Use the gateway’s split product rather than building our own ledger; daily reconciliation report from day one |
| App store review for white-label apps | Delays launches; Apple may reject near-identical apps | Distinct content and listing per brand; publish under the brand’s own developer account; web ordering works on day one regardless |
| Outlet staff miss orders on the tablet | Auto-rejections, lost revenue | Loud repeating alerts, SMS and call escalation, simple console tested with real kitchen staff |
| POS integration expected by Chain clients | Staff re-key orders into POS, adoption suffers | Petpooja integration as the first post-launch item; choose pilot chains whose POS we support |
| Scope creep from early clients | The one-codebase model breaks | Feature flags and configuration, not forks; custom work priced or declined, as the PRD sets out |

### Open questions

- [ ] Which payment gateway, and does its split settlement product support our fee and refund flows?
- [ ] Which two 3PL partners in our launch city, and who pays them: the restaurant directly, or through a wallet we manage?
- [ ] Does the MVP ship native apps for all Growth and Chain pilots, or web ordering first and apps a few weeks later?
- [ ] Custom domain per brand from day one, or a subdomain to start?
- [ ] Which POS integration comes first after Petpooja, if any pilot needs another?
- [ ] Who handles end-customer support calls in the pilot: the restaurant, our team, or both?

### Delivery plan (about 16 weeks)

| Weeks | Milestone | Main deliverables |
| --- | --- | --- |
| 1 to 2 | Foundations | Vendor spikes (gateway, 3PL, maps), repo and CI, infrastructure as code, identity and tenancy with RLS |
| 3 to 6 | Menu and ordering | Catalogue, outlets and zones, cart and pricing, web ordering site, OTP login |
| 7 to 9 | Pay and fulfil | Payments and refunds, order state machine, outlet console with real time, first 3PL adapter |
| 10 to 12 | Engage and report | Brand admin, coupons, push and SMS, basic reports, second 3PL adapter and fallback, mobile app builds |
| 13 to 14 | Hardening | Load test at 10x MVP peak, penetration test, observability and alerts, runbooks |
| 15 to 16 | Pilot launch | 2 to 3 pilot restaurants live on web, first brand apps in the stores, daily review of every failed or late order |

Next steps: confirm the open questions above, run the week 1 vendor spikes, then turn sections 6 to 9 into architecture decision records (ADRs) and a backlog.
