# Restaurant Airtribe MVP: Low-level design

## 1. Purpose, scope and conventions

This LLD turns the MVP HLD into buildable detail: the code layout, every table, every endpoint, the order state machine, vendor adapter contracts and the background jobs. An engineer should be able to pick a module from section 2 and build it without guessing. It covers Phase 1 scope only (16 weeks, gate of 10 paying restaurants); the HLD’s out-of-scope list still applies.

Decisions this LLD fixes where the HLD left a choice open:

| Topic | HLD options | LLD choice | Why |
| --- | --- | --- | --- |
| ORM | Prisma or Drizzle | Drizzle ORM, SQL migrations via drizzle-kit | Plain SQL access makes RLS session settings and PostGIS queries simple |
| Payment gateway | Razorpay or Cashfree | Razorpay (Orders, Checkout, Route, Refunds) behind a `PaymentProvider` interface | HLD recommendation; adapter keeps Cashfree a swap |
| 3PL | Two of Shadowfax, Porter, Borzo, Rapido | One `DeliveryProvider` interface; first two adapters picked after the week 1 spike | Partner APIs differ; the interface does not |
| Validation | not set | Zod schemas in a shared package, used by API and clients | One source for request types and OpenAPI generation |
| Money | not set | Integer paise (`bigint`) everywhere, never floats | No rounding drift in tax and refunds |

Conventions used throughout:

- IDs are UUID v7 (time ordered), generated in the app. Public order numbers are short per-brand sequences such as `MZ-104233`.
- Times are `timestamptz` in UTC; the clients show IST.
- Money is paise in `bigint` columns named `*_paise`. Tax rates are basis points (`500` = 5%).
- Every tenant table has `brand_id uuid not null` and an RLS policy (section 7).
- Soft delete only where history matters (menu items, outlets): `archived_at timestamptz`.
- API JSON is camelCase; database columns are snake\_case.
- Enums are Postgres `text` columns with `CHECK` constraints, so adding a value is a cheap migration.

## 2. Codebase and module layout

One pnpm monorepo with Turborepo builds five apps and shared packages. The backend is one NestJS app started in two modes, `api` and `worker`, from the same image.

```
repo/
  apps/
    backend/            NestJS modular monolith (MODE=api | worker)
    web/                Next.js customer ordering site, all brands
    mobile/             Expo React Native app, built per brand
    console/            Vite + React outlet console (PWA)
    admin/              Vite + React brand admin and platform admin (route groups)
  packages/
    contracts/          Zod schemas, DTO types, OpenAPI generator, event types
    api-client/         Generated typed REST client used by all frontends
    ui/                 Shared React components and theme tokens
    config/             ESLint, tsconfig, Prettier presets
  infra/terraform/      AWS Mumbai stacks: network, rds, redis, ecs, cdn
  brands/               One JSON file per brand for mobile builds (name, bundle id, icons)
```

Inside `apps/backend/src`, each module follows the same shape so that it can later move into its own service:

```
modules/orders/
  orders.module.ts        Nest module wiring
  api/                    Controllers per audience: store, outlet, admin, platform
  app/                    Use cases (PlaceOrder, AcceptOrder, ...), one class each
  domain/                 State machine, pure pricing and rules, no I/O
  infra/                  Drizzle repositories, provider adapters
  events/                 Event payload types this module emits and handlers it subscribes
  jobs/                   BullMQ processors (worker mode only)
  orders.public.ts        The only file other modules may import
```

Module rules, enforced by an ESLint boundaries rule in CI:

1. A module reads another module only through its `*.public.ts` facade (synchronous function calls).
2. A module never writes another module’s tables. Side effects across modules go through domain events on the outbox.
3. `domain/` has no framework or database imports, so the state machine and pricing are unit tested in isolation.
4. External vendors are reached only from `infra/adapters/*` behind an interface in `domain/ports.ts`.

Modules and the facades they expose:

| Module | Folder | Public facade (examples) | Emits |
| --- | --- | --- | --- |
| Identity and access | `identity` | `verifyToken`, `getStaffRoles` | `customer.registered` |
| Tenant and configuration | `tenant` | `resolveBrandByHost`, `getBrandSettings`, `isFeatureOn` | `brand.updated` |
| Catalogue | `catalogue` | `getOutletMenu`, `getItemsForPricing` | `menu.updated`, `stock.changed` |
| Outlet and serviceability | `outlets` | `findServingOutlet`, `deliveryFee`, `isOpenAt` | `outlet.status_changed` |
| Cart and pricing | `pricing` | `createQuote`, `verifyQuote` | none |
| Orders | `orders` | `getOrder`, `markPaid`, `applyDeliveryUpdate` | `order.*` (section 5) |
| Payments | `payments` | `createIntent`, `refund` | `payment.captured`, `payment.failed`, `refund.processed` |
| Delivery | `delivery` | `getActiveJob` | `delivery.assigned`, `delivery.picked_up`, `delivery.delivered`, `delivery.failed` |
| Notifications | `notifications` | `send(templateKey, recipient, vars)` | none |
| CRM and marketing | `crm` | `validateCoupon`, `redeem`, `release` | `campaign.sent` |
| Analytics | `analytics` | none (read only) | none |
| Audit | `audit` | `record(actor, action, target, before, after)` | none |
| Platform (shared infra) | `platform` | `db`, `outbox`, `realtime`, `clock`, `idempotency` | none |

## 3. Data model

All data lives in one PostgreSQL 16 database with PostGIS, one schema per module (`tenant`, `catalogue`, `orders`, ...) so table ownership is visible. Below is the starting DDL for the MVP; migrations are written in SQL and reviewed like code. Columns common to every table (`created_at`, `updated_at` default `now()`) are left out for brevity.

### 3.1 Tenant, identity and outlets

```sql
create table tenant.brands (
  id uuid primary key,
  slug text unique not null,                -- subdomain: {slug}.ourplatform.in
  name text not null,
  plan text not null check (plan in ('starter','growth','chain')),
  status text not null default 'onboarding' check (status in ('onboarding','live','suspended')),
  theme jsonb not null default '{}',        -- colours, logo keys, fonts
  settings jsonb not null default '{}',     -- accept_timeout_s, cod_enabled, packaging rules
  gateway_account_id text,                  -- Razorpay Route linked account
  order_seq bigint not null default 100000,
  order_prefix text not null                -- e.g. 'MZ'
);
create table tenant.brand_domains (
  host text primary key, brand_id uuid not null references tenant.brands,
  verified_at timestamptz
);
create table tenant.feature_flags (
  brand_id uuid references tenant.brands, key text, enabled boolean not null,
  primary key (brand_id, key)
);

create table identity.staff_users (
  id uuid primary key, email text unique, phone text unique,
  password_hash text, name text not null, status text not null default 'active'
);
create table identity.staff_roles (
  staff_id uuid references identity.staff_users,
  brand_id uuid,                            -- null only for platform roles
  outlet_id uuid,                           -- set for outlet_staff
  role text not null check (role in ('platform_admin','platform_support','brand_owner','brand_manager','outlet_manager','outlet_staff')),
  primary key (staff_id, brand_id, outlet_id, role)
);
create table identity.refresh_tokens (
  id uuid primary key, subject_type text not null, subject_id uuid not null,
  brand_id uuid, token_hash text not null, device_id text,
  expires_at timestamptz not null, revoked_at timestamptz
);

create table outlets.outlets (
  id uuid primary key, brand_id uuid not null references tenant.brands,
  name text not null, address text not null, location geography(Point,4326) not null,
  phone text, gstin text not null, fssai_no text not null,
  status text not null default 'closed' check (status in ('open','paused','closed')),
  paused_until timestamptz,
  prep_time_default_min int not null default 20,
  delivery_mode text not null default '3pl' check (delivery_mode in ('3pl','own')),
  primary_partner text, fallback_partner text,
  rider_assign_timeout_s int not null default 300,
  archived_at timestamptz
);
create table outlets.outlet_hours (
  outlet_id uuid references outlets.outlets, brand_id uuid not null,
  weekday smallint check (weekday between 0 and 6),
  opens time not null, closes time not null      -- closes < opens means past midnight
);
create table outlets.delivery_zones (
  id uuid primary key, brand_id uuid not null, outlet_id uuid not null references outlets.outlets,
  name text, area geography(Polygon,4326) not null,
  fee_rule jsonb not null,                  -- {base_paise, per_km_paise, free_above_paise}
  min_order_paise bigint not null default 0, priority int not null default 0
);
create index on outlets.delivery_zones using gist (area);
```

### 3.2 Catalogue

```sql
create table catalogue.categories (
  id uuid primary key, brand_id uuid not null, name text not null,
  sort int not null default 0, archived_at timestamptz
);
create table catalogue.items (
  id uuid primary key, brand_id uuid not null, category_id uuid references catalogue.categories,
  name text not null, description text, base_price_paise bigint not null,
  tax_rate_bp int not null default 500,     -- 5% GST on restaurant food by default
  packaging_paise bigint not null default 0,
  veg_type text check (veg_type in ('veg','non_veg','egg')),
  photo_key text, tags text[] not null default '{}',
  sort int not null default 0, archived_at timestamptz
);
create table catalogue.modifier_groups (
  id uuid primary key, brand_id uuid not null, name text not null,
  min_select int not null default 0, max_select int not null default 1
);
create table catalogue.modifiers (
  id uuid primary key, brand_id uuid not null, group_id uuid references catalogue.modifier_groups,
  name text not null, price_paise bigint not null default 0, sort int not null default 0
);
create table catalogue.item_modifier_groups (
  item_id uuid references catalogue.items, group_id uuid references catalogue.modifier_groups,
  brand_id uuid not null, sort int not null default 0, primary key (item_id, group_id)
);
create table catalogue.outlet_items (
  outlet_id uuid, item_id uuid references catalogue.items, brand_id uuid not null,
  price_override_paise bigint, available boolean not null default true,
  out_of_stock_until timestamptz,           -- null = in stock
  primary key (outlet_id, item_id)
);
create table catalogue.outlet_modifiers (
  outlet_id uuid, modifier_id uuid, brand_id uuid not null,
  out_of_stock_until timestamptz, primary key (outlet_id, modifier_id)
);
```

Combos are an item whose modifier groups are the combo slots, so they need no extra tables in the MVP.

### 3.3 Customers and CRM

```sql
create table crm.customers (
  id uuid primary key, brand_id uuid not null, phone text not null, name text, email text,
  marketing_consent boolean not null default false, consent_at timestamptz,
  order_count int not null default 0, last_order_at timestamptz, lifetime_paise bigint not null default 0,
  deleted_at timestamptz,
  unique (brand_id, phone)
);
create table crm.addresses (
  id uuid primary key, brand_id uuid not null, customer_id uuid not null references crm.customers,
  label text, line1 text not null, line2 text, landmark text, pincode text,
  location geography(Point,4326) not null
);
create table crm.device_tokens (
  token text primary key, brand_id uuid not null, customer_id uuid references crm.customers,
  platform text check (platform in ('android','ios','web')), last_seen_at timestamptz
);
create table crm.coupons (
  id uuid primary key, brand_id uuid not null, code text not null,
  kind text not null check (kind in ('flat','percent','free_delivery')),
  value int not null,                       -- paise for flat, basis points for percent
  max_discount_paise bigint, min_order_paise bigint not null default 0,
  starts_at timestamptz, ends_at timestamptz,
  total_limit int, per_customer_limit int not null default 1, used_count int not null default 0,
  first_order_only boolean not null default false, outlet_ids uuid[],
  status text not null default 'active', unique (brand_id, code)
);
create table crm.redemptions (
  id uuid primary key, brand_id uuid not null, coupon_id uuid not null, customer_id uuid not null,
  order_id uuid not null unique, discount_paise bigint not null,
  status text not null check (status in ('held','redeemed','released'))
);
create table crm.segments (
  id uuid primary key, brand_id uuid not null, name text not null,
  rules jsonb not null                      -- e.g. {min_orders:3, inactive_days:30, outlet_ids:[]}
);
create table crm.campaigns (
  id uuid primary key, brand_id uuid not null, segment_id uuid references crm.segments,
  channel text check (channel in ('push','sms')), template_key text not null, vars jsonb,
  coupon_id uuid, scheduled_at timestamptz,
  status text not null default 'draft' check (status in ('draft','scheduled','sending','sent','cancelled')),
  stats jsonb not null default '{}'         -- targeted, sent, delivered, orders, revenue_paise
);
```

### 3.4 Orders, payments and delivery

```sql
create table orders.orders (
  id uuid primary key, brand_id uuid not null, outlet_id uuid not null, customer_id uuid not null,
  number text not null,                     -- MZ-104233, unique per brand
  type text not null check (type in ('delivery','takeaway')),
  status text not null,                     -- section 5
  scheduled_for timestamptz,
  payment_method text not null check (payment_method in ('online','cod')),
  address_snapshot jsonb,                   -- copy of address at order time
  subtotal_paise bigint not null, discount_paise bigint not null default 0,
  packaging_paise bigint not null default 0, delivery_fee_paise bigint not null default 0,
  tax_paise bigint not null, total_paise bigint not null,
  quote_id uuid not null, coupon_id uuid,
  prep_time_min int, accepted_at timestamptz, ready_at timestamptz,
  completed_at timestamptz, cancel_reason text, cancelled_by text,
  customer_note text, idempotency_key text not null,
  version int not null default 0,           -- optimistic lock for status changes
  unique (brand_id, number), unique (brand_id, idempotency_key)
);
create index on orders.orders (outlet_id, status) where status not in ('DELIVERED','COMPLETED','CANCELLED','REJECTED');
create index on orders.orders (brand_id, customer_id, created_at desc);

create table orders.order_items (
  id uuid primary key, brand_id uuid not null, order_id uuid not null references orders.orders,
  item_id uuid not null, name text not null, unit_price_paise bigint not null,
  modifiers jsonb not null default '[]',    -- [{id,name,price_paise}]
  qty int not null check (qty > 0), tax_rate_bp int not null, line_total_paise bigint not null
);
create table orders.order_events (
  id bigserial primary key, brand_id uuid not null, order_id uuid not null,
  from_status text, to_status text not null,
  actor_type text not null check (actor_type in ('customer','staff','system','partner','gateway')),
  actor_id text, reason text, at timestamptz not null default now()
);
create table orders.quotes (
  id uuid primary key, brand_id uuid not null, outlet_id uuid not null, customer_id uuid,
  payload jsonb not null,                   -- full priced cart
  total_paise bigint not null, expires_at timestamptz not null, used_at timestamptz
);

create table payments.payments (
  id uuid primary key, brand_id uuid not null, order_id uuid not null,
  provider text not null default 'razorpay', provider_order_id text unique, provider_payment_id text unique,
  method text, amount_paise bigint not null,
  status text not null check (status in ('created','authorized','captured','failed')),
  failure_code text, captured_at timestamptz
);
create table payments.refunds (
  id uuid primary key, brand_id uuid not null, payment_id uuid not null references payments.payments,
  order_id uuid not null, amount_paise bigint not null, reason text not null,
  actor_type text not null, actor_id text, provider_refund_id text unique,
  status text not null check (status in ('requested','processed','failed')),
  idempotency_key text not null unique
);
create table payments.settlement_lines (
  id uuid primary key, brand_id uuid not null, provider_settlement_id text,
  payment_id uuid, amount_paise bigint, platform_fee_paise bigint, settled_on date,
  matched boolean not null default false
);

create table delivery.jobs (
  id uuid primary key, brand_id uuid not null, order_id uuid not null, outlet_id uuid not null,
  partner text not null, partner_job_id text, attempt int not null,
  status text not null check (status in ('requested','assigned','arrived_pickup','picked_up','delivered','cancelled','failed')),
  quoted_fee_paise bigint, final_fee_paise bigint,
  rider_name text, rider_phone_masked text, tracking_url text,
  eta_pickup_at timestamptz, eta_drop_at timestamptz, failure_reason text,
  unique (partner, partner_job_id)
);
create unique index one_active_job on delivery.jobs (order_id)
  where status in ('requested','assigned','arrived_pickup','picked_up');
create table delivery.rider_locations (
  job_id uuid not null, brand_id uuid not null, location geography(Point,4326), at timestamptz not null
);                                          -- dropped after 30 days by a nightly job
```

### 3.5 Platform tables

```sql
create table platform.outbox (
  id bigserial primary key, brand_id uuid, type text not null, aggregate_id uuid not null,
  payload jsonb not null, created_at timestamptz not null default now(), published_at timestamptz
);
create index on platform.outbox (id) where published_at is null;
create table platform.idempotency_keys (
  scope text, key text, request_hash text not null, response jsonb, status_code int,
  expires_at timestamptz not null, primary key (scope, key)
);
create table platform.webhook_inbox (
  provider text, event_id text, payload jsonb not null, received_at timestamptz default now(),
  processed_at timestamptz, primary key (provider, event_id)
);
create table audit.audit_log (
  id bigserial primary key, brand_id uuid, actor_id uuid not null, actor_role text not null,
  action text not null, target_type text, target_id text, before jsonb, after jsonb,
  ip inet, at timestamptz not null default now()
);                                          -- app role has insert and select only
```

### 3.6 Analytics tables

Reporting tables live in schema `analytics` and are updated by event handlers in the worker; dashboards query them on the read replica.

| Table | Grain | Key columns |
| --- | --- | --- |
| `daily_outlet_sales` | brand, outlet, day | orders, gross\_paise, discount\_paise, net\_paise, aov\_paise, cancelled, cod\_orders |
| `hourly_outlet_orders` | brand, outlet, day, hour | orders, net\_paise |
| `daily_item_sales` | brand, outlet, day, item | qty, net\_paise |
| `daily_coupon_results` | brand, coupon, day | redemptions, discount\_paise, net\_paise |
| `daily_delivery_stats` | brand, outlet, partner, day | jobs, fallbacks, failures, avg\_assign\_s, avg\_pickup\_s, avg\_drop\_s, fee\_paise |
| `customer_repeat` (materialised view, 15 min) | brand, month | new\_customers, repeat\_customers, repeat\_rate\_bp |

Retention follows the HLD: orders, invoices and payments 8 years; rider locations 30 days; marketing data removed on a deletion request by anonymising `crm.customers` (phone hashed, name and email nulled) while keeping order totals for tax.

## 4. API contracts

The API is REST + JSON under `/v1`, split into five route groups by audience. Zod schemas in `packages/contracts` define every request and response; the OpenAPI 3.1 file and the typed client are generated from them, and CI fails if the committed spec drifts.

### 4.1 Common rules

- **Brand resolution.** `/v1/store` resolves the brand from the `Host` header (via `tenant.brand_domains`) or, for mobile apps, from the `X-Brand-Id` header baked into the build. Staff routes take the brand from the token.
- **Auth header.** `Authorization: Bearer <access JWT>`; 15 minute access tokens, 30 day rotating refresh tokens.
- **Idempotency.** `POST /orders`, `POST /refunds` and every payment write require `Idempotency-Key` (UUID). The key, a hash of the body and the response are stored for 24 hours; a repeat returns the stored response; the same key with a different body returns `409 IDEMPOTENCY_MISMATCH`.
- **Pagination.** Cursor based: `?limit=50&cursor=<opaque>` returns `{ items, nextCursor }`.
- **Rate limits.** Redis token buckets: OTP send 3 per phone per 10 min and 10 per IP per hour; store API 120 requests per minute per IP; admin API 600 per minute per brand.
- **Errors.** One shape everywhere:

```json
{ "error": { "code": "ITEM_OUT_OF_STOCK", "message": "Paneer Bowl is out of stock", "details": { "itemId": "..." }, "traceId": "4bf92f..." } }
```

| HTTP | Codes used |
| --- | --- |
| 400 | `VALIDATION_FAILED` |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `OTP_INVALID` |
| 403 | `FORBIDDEN`, `OUTLET_SCOPE` |
| 404 | `NOT_FOUND` |
| 409 | `INVALID_TRANSITION`, `IDEMPOTENCY_MISMATCH`, `QUOTE_EXPIRED`, `QUOTE_CHANGED`, `VERSION_CONFLICT` |
| 422 | `NOT_SERVICEABLE`, `OUTLET_CLOSED`, `ITEM_OUT_OF_STOCK`, `COUPON_INVALID`, `BELOW_MIN_ORDER`, `REFUND_EXCEEDS_CAPTURED` |
| 429 | `RATE_LIMITED` |
| 502 / 503 | `PROVIDER_UNAVAILABLE` |

### 4.2 Auth (`/v1/auth`)

| Method and path | Body | Returns |
| --- | --- | --- |
| POST `/auth/otp` | `{ phone }` | `{ requestId, resendInS }` |
| POST `/auth/verify` | `{ requestId, otp, deviceId }` | `{ accessToken, refreshToken, customer }` (creates customer for this brand if new) |
| POST `/auth/staff/login` | `{ email or phone, password }` then OTP step | `{ accessToken, refreshToken, roles }` |
| POST `/auth/refresh` | `{ refreshToken }` | new token pair; old refresh token revoked |
| POST `/auth/logout` | none | revokes refresh token |

OTPs are 6 digits, stored as a hash in Redis for 5 minutes, at most 5 tries.

### 4.3 Store API (`/v1/store`, customers)

| Method and path | Auth | Purpose |
| --- | --- | --- |
| GET `/brand` | public | Theme, settings, outlets summary, legal links |
| POST `/serviceability` | public | `{ lat, lng }` in; `{ outletId, deliveryFeePaise, minOrderPaise, etaMin }` or `NOT_SERVICEABLE` |
| GET `/outlets/{id}/menu` | public | Cached menu with prices and stock; `ETag` for 304s |
| POST `/quotes` | optional | Cart in, signed quote out (below) |
| POST `/orders` | customer | Create order from quote (below) |
| POST `/orders/{id}/payment/verify` | customer | Checkout callback `{ razorpayPaymentId, razorpayOrderId, signature }`; speeds up PLACED before the webhook arrives |
| POST `/orders/{id}/cancel` | customer | Allowed only while PENDING\_PAYMENT or PLACED |
| GET `/orders/{id}` | customer | Status, timeline, items, rider info and tracking URL |
| GET `/me/orders` | customer | Order history, paginated |
| POST `/orders/{id}/reorder` | customer | Builds a new cart from a past order, dropping unavailable items |
| GET, POST, PATCH, DELETE `/me/addresses` | customer | Saved addresses |
| PATCH `/me` | customer | Name, email, marketing consent |
| POST `/me/devices` | customer | Register push token |
| POST `/orders/{id}/rating` | customer | 1 to 5 stars and a comment |
| POST `/me/data-requests` | customer | DPDP export or delete |

Quote request and response:

```json
POST /v1/store/quotes
{ "outletId": "...", "type": "delivery", "addressId": "...", "scheduledFor": null,
  "items": [ { "itemId": "...", "qty": 2, "modifierIds": ["..."] } ],
  "couponCode": "WELCOME50" }

200
{ "quoteId": "...", "expiresAt": "2026-12-19T10:10:00Z",
  "lines": [ { "itemId": "...", "name": "Paneer Bowl", "qty": 2, "unitPricePaise": 24900, "lineTotalPaise": 49800 } ],
  "subtotalPaise": 49800, "discountPaise": 5000, "packagingPaise": 2000,
  "deliveryFeePaise": 3000, "taxPaise": 2340, "totalPaise": 52140,
  "warnings": [], "signature": "hmac..." }
```

Order creation:

```json
POST /v1/store/orders      Idempotency-Key: 6f1c...
{ "quoteId": "...", "signature": "hmac...", "paymentMethod": "online", "customerNote": "Less spicy" }

201
{ "orderId": "...", "number": "MZ-104233", "status": "PENDING_PAYMENT",
  "payment": { "provider": "razorpay", "providerOrderId": "order_N...", "amountPaise": 52140, "keyId": "rzp_live_..." } }
```

For `cod` the order goes straight to PLACED and `payment` is null.

### 4.4 Outlet console API (`/v1/outlet`)

Every route checks that the staff member holds a role on the outlet in the path.

| Method and path | Purpose |
| --- | --- |
| GET `/outlets/{id}/orders?status=active` | Inbox: all non-final orders, newest first |
| GET `/orders/{id}` | Order detail with items, note, customer first name, masked phone |
| POST `/orders/{id}/accept` | `{ prepTimeMin, version }` |
| POST `/orders/{id}/reject` | `{ reason, version }`, reason from a fixed list |
| POST `/orders/{id}/ready` | Mark ready for pickup |
| POST `/orders/{id}/handover` | Own-rider or takeaway: picked up or collected |
| POST `/orders/{id}/own-rider` | Switch delivery to the brand’s own rider `{ riderName, riderPhone }` |
| PATCH `/outlets/{id}/status` | `{ status: open, paused, closed, pausedUntil }` |
| PATCH `/outlets/{id}/stock` | `{ items: [{ itemId, outOfStockUntil }], modifiers: [...] }`; `null` = back in stock |
| GET `/outlets/{id}/summary?date=` | Today’s orders and sales |

### 4.5 Brand admin API (`/v1/admin`)

| Resource | Routes |
| --- | --- |
| Menu | CRUD `/categories`, `/items`, `/modifier-groups`, `/modifiers`; PUT `/items/{id}/modifier-groups`; POST `/items/{id}/photo` returns an S3 presigned upload URL |
| Outlet overrides | PUT `/outlets/{id}/items/{itemId}` `{ priceOverridePaise, available }` |
| Outlets | CRUD `/outlets`, PUT `/outlets/{id}/hours`, CRUD `/outlets/{id}/zones` (GeoJSON polygon) |
| Orders | GET `/orders` (filters: outlet, status, date, number, phone); GET `/orders/{id}`; POST `/orders/{id}/refunds` `{ amountPaise, reason }` |
| Customers | GET `/customers` (search by phone or name), GET `/customers/{id}` with order history |
| Coupons | CRUD `/coupons`, GET `/coupons/{id}/stats` |
| Segments and campaigns | CRUD `/segments`, GET `/segments/{id}/preview` (count), CRUD `/campaigns`, POST `/campaigns/{id}/schedule`, POST `/campaigns/{id}/cancel` |
| Reports | GET `/reports/sales`, `/reports/items`, `/reports/hourly`, `/reports/coupons`, `/reports/delivery`, `/reports/repeat`; `?from&to&outletId&format=csv` |
| Staff | CRUD `/staff` with roles and outlet scope |
| Brand | GET, PATCH `/brand` (theme, settings), GET `/qr?outletId=` (PNG for packaging) |

### 4.6 Platform admin API (`/v1/platform`)

CRUD `/brands` (plan, status, gateway account), POST `/brands/{id}/domains`, PUT `/brands/{id}/flags`, GET `/orders` across brands, POST `/orders/{id}/refunds`, POST `/orders/{id}/force-status` (support override with a mandatory reason, audited), GET `/stuck-orders`, POST `/impersonate` (30 minute brand-scoped token, audited), GET `/reconciliation?date=`.

### 4.7 Webhooks (`/v1/hooks`)

| Path | Verification | Handling |
| --- | --- | --- |
| POST `/hooks/razorpay` | HMAC SHA256 of raw body with webhook secret, `X-Razorpay-Signature` | Insert into `webhook_inbox` by event id, return 200 at once, process in worker |
| POST `/hooks/delivery/{partner}` | Partner signature or shared secret, IP allow list where published | Same inbox pattern; map to `DeliveryUpdate` in the adapter |
| POST `/hooks/sms/{provider}` | Shared secret | Delivery receipts for campaign stats |

### 4.8 Real-time channels

Socket.IO on the `api` service, path `/rt`, Redis adapter for fan-out across tasks. The client authenticates with its access token on connect and joins rooms the server allows.

| Room | Who joins | Events (IDs and status only) |
| --- | --- | --- |
| `outlet:{outletId}` | Staff of that outlet | `order.new`, `order.updated`, `order.cancelled`, `outlet.status`, `stock.changed` |
| `order:{orderId}` | The ordering customer | `order.status`, `delivery.update` (rider position at most every 10 s) |

On reconnect the console calls `GET /outlets/{id}/orders?status=active` to replay anything missed; events are hints, REST is the truth.

## 5. Order state machine and key flows

The Orders module owns one state machine; every other module changes an order only by calling a use case on the Orders facade, which validates the transition, writes the new status, an `order_events` row and an outbox event in one transaction.

**Every order moves through one state machine from payment to delivery**

```mermaid
stateDiagram-v2
  state "CANCELLED or REJECTED (auto refund, coupon released)" as ENDED
  PENDING_PAYMENT --> PLACED: paid
  PLACED --> ACCEPTED: staff accept
  ACCEPTED --> RIDER_ASSIGNED: 3PL rider
  ACCEPTED --> READY
  RIDER_ASSIGNED --> READY
  READY --> PICKED_UP
  PICKED_UP --> DELIVERED
  READY --> COMPLETED: takeaway collected
  PENDING_PAYMENT --> ENDED: unpaid
  PLACED --> ENDED: reject, cancel or 3 min timeout
```

Support can also cancel after acceptance.

Delivery orders run along the top row and back along the second; the kitchen can mark READY before a rider is assigned, and takeaway ends at COMPLETED.

### 5.1 Transitions

| From | To | Trigger | Guard | Side effects (via outbox) |
| --- | --- | --- | --- | --- |
| (new) | PENDING\_PAYMENT | `POST /orders`, online | Quote valid, unused, signature ok | Hold coupon; create gateway order; start 15 min payment timer |
| (new) | PLACED | `POST /orders`, COD | Outlet COD on, quote valid | `order.placed` |
| PENDING\_PAYMENT | PLACED | `payment.captured` | Amount equals `total_paise` | `order.placed`: console alert, customer confirmation, accept timer |
| PENDING\_PAYMENT | CANCELLED | Payment timer, customer cancel | No captured payment | Release coupon |
| PLACED | ACCEPTED | Staff accept | Staff on outlet; `version` matches | `order.accepted`: schedule rider booking, notify customer |
| PLACED | REJECTED | Staff reject, or 3 min accept timer | none | Full refund if paid; release coupon |
| PLACED | CANCELLED | Customer cancel | none | Full refund if paid; release coupon |
| ACCEPTED | RIDER\_ASSIGNED | `delivery.assigned` | Type delivery | Notify customer with rider name |
| ACCEPTED, RIDER\_ASSIGNED | READY | Staff mark ready | none | Start 15 min pickup watch |
| ACCEPTED, RIDER\_ASSIGNED, READY | PICKED\_UP | `delivery.picked_up` or own-rider handover | Type delivery | Notify customer; start tracking |
| PICKED\_UP | DELIVERED | `delivery.delivered`, or staff confirm for own rider | none | Redeem coupon; update customer stats; rating request in 30 min |
| READY | COMPLETED | Staff mark collected | Type takeaway | Redeem coupon; update customer stats |
| ACCEPTED, RIDER\_ASSIGNED, READY | CANCELLED | Support or brand admin only, reason required | none | Cancel delivery job; refund per support choice |

Two LLD decisions sit on top of the HLD table. First, the rider’s progress lives on `delivery.jobs`; the order only moves to RIDER\_ASSIGNED if it is still ACCEPTED, so a kitchen that marks READY early is not overwritten. Second, a pickup event moves the order to PICKED\_UP from any earlier kitchen state, because riders sometimes leave before staff press Ready.

The transition is a single conditional update, so two racing actors cannot both win:

```sql
update orders.orders set status = $to, version = version + 1, accepted_at = coalesce(accepted_at, $now)
where id = $id and status = any($allowedFrom) and version = $expectedVersion
returning *;
-- 0 rows: reload; if already in $to return success (idempotent), else 409 INVALID_TRANSITION
```

### 5.2 Timers

Timers are BullMQ delayed jobs with a deterministic job id, so re-scheduling is idempotent. Each handler re-reads the order and does nothing if the state has moved on. A sweeper job runs every minute and catches any order past its deadline, in case a delayed job is lost.

| Timer job id | Set when | Fires after | Action |
| --- | --- | --- | --- |
| `{orderId}:pay` | PENDING\_PAYMENT | 15 min | Query gateway once; if not captured, cancel |
| `{orderId}:accept-alert` | PLACED | 90 s | SMS and IVR call to outlet manager; escalate in console |
| `{orderId}:accept` | PLACED | `brand.settings.accept_timeout_s` (default 180 s) | Auto-reject with reason `NOT_ACCEPTED`, full refund |
| `{orderId}:book` | ACCEPTED | `max(0, prep_time − partner pickup ETA)` | Request rider (5.4) |
| `{jobId}:assign` | Job requested | `outlet.rider_assign_timeout_s` (default 300 s) | Cancel job, book fallback or alert outlet |
| `{orderId}:pickup-watch` | READY | 15 min | Add to support stuck queue |
| `{orderId}:rate` | DELIVERED, COMPLETED | 30 min | Push or SMS rating link |

Scheduled orders sit in PLACED with the accept timer starting 45 minutes before `scheduled_for` (brand setting); the console shows them in a separate Upcoming tab until then.

### 5.3 Place and pay

1. Client calls `POST /serviceability` with the address point. Outlets returns the highest-priority zone containing the point whose outlet is open (`ST_Covers(area, point)`), plus fee and ETA.
2. Client loads `GET /outlets/{id}/menu` (Redis key `menu:{outletId}:v{n}`, rebuilt on change).
3. `POST /quotes` runs the pricing algorithm (5.6), stores the quote for 10 minutes and returns it with an HMAC signature over `quoteId|totalPaise|expiresAt`.
4. `POST /orders` in one transaction: check idempotency key, verify signature and expiry, mark quote used, re-check stock and outlet open, allocate number (`update tenant.brands set order_seq = order_seq + 1 returning order_seq`), insert order and items, hold coupon redemption, insert `payments.payments` (created), write outbox. After commit, call Razorpay Orders API with `receipt = orderId` and `amount = total_paise`; store `provider_order_id`.
5. Client opens Razorpay Checkout. On success it calls `/payment/verify`; the server checks `HMAC(order_id|payment_id)` and marks the payment authorized or captured (auto-capture on).
6. The `payment.captured` webhook arrives (or the verify call wins first). Payments updates the row and calls `orders.markPaid(orderId, amount)`; the second arrival is a no-op.
7. Outbox publishes `order.placed`: realtime pushes to `outlet:{id}`, Notifications sends the confirmation, the accept timer starts.

If the gateway call in step 4 fails, the order stays in PENDING\_PAYMENT without a `provider_order_id`, the client gets `502 PROVIDER_UNAVAILABLE`, and the payment timer cancels it later. A captured payment for an order that is already CANCELLED triggers an automatic full refund.

### 5.4 Rider booking and fallback

1. `order.accepted` schedules `{orderId}:book`. For own-rider outlets nothing is booked; staff use the handover button.
2. The book job loads the outlet’s partner list `[primary, fallback]`, picks the first partner not yet tried for this order and with its circuit closed, and calls `provider.createJob(...)` with pickup (outlet), drop (address snapshot), order value, COD amount if any, and `clientRef = {orderId}:{attempt}`.
3. Insert `delivery.jobs` (requested, attempt n) and schedule `{jobId}:assign`.
4. Partner webhooks (and a 30 s poll while the job is active) map to `DeliveryUpdate { status, rider, eta, location }`. Delivery updates the job and calls `orders.applyDeliveryUpdate`.
5. On assign timeout or a `failed` status before pickup: `provider.cancelJob`, mark the job cancelled, go back to step 2. When no partner is left, emit `delivery.exhausted`: the console shows a red banner with the own-rider action, and support gets an alert.
6. Failure after pickup is never retried automatically; it goes to the support queue.

### 5.5 Refunds

1. A refund request (console reject, auto-reject, admin, platform) calls `payments.refund(orderId, amountPaise, reason, actor, idempotencyKey)`.
2. Guard: sum of non-failed refunds plus this amount is at most the captured amount; otherwise `REFUND_EXCEEDS_CAPTURED`.
3. Insert refund (requested) and an outbox event in one transaction; the worker calls Razorpay Refunds API with `speed=normal` and the idempotency key as the receipt.
4. `refund.processed` webhook marks it processed and emits `refund.processed`; Notifications tells the customer. `refund.failed` puts it in the support queue.
5. COD orders cannot be refunded through the gateway; the admin records a manual refund with a note.

### 5.6 Pricing algorithm

Pricing is a pure function in `pricing/domain`, unit tested against a table of cases.

1. For each line: unit price = outlet override or item base price, plus selected modifier prices. Reject if the item or a modifier is unavailable, or a group’s min and max selections are broken.
2. `subtotal = Σ unit × qty`.
3. Coupon: check dates, status, outlet list, min order, first-order rule, total and per-customer limits. Discount = flat value, or percent of subtotal capped at `max_discount_paise`, or the delivery fee for free delivery. Spread the discount across lines in proportion to line value so GST is charged on the discounted value.
4. `packaging = Σ item packaging × qty` (brand setting can make it a flat per-order charge).
5. Delivery fee from the zone rule: `base + per_km × max(0, km − included_km)`, zero above `free_above_paise`.
6. Tax: per line, `round(discounted line × tax_rate_bp / 10000)`; packaging taxed at the highest food rate on the order. Restaurant food is 5% GST (CGST 2.5% + SGST 2.5%); delivery fee GST treatment is an open question for finance.
7. `total = subtotal − discount + packaging + delivery + tax`. Round each step to whole paise, half up.

### 5.7 Menu change and stock

A menu or stock write commits, then emits `menu.updated` or `stock.changed` with the affected outlet ids. A worker handler rebuilds `menu:{outletId}` (one query joining items, overrides, modifiers and stock), bumps the version, purges the CDN path for the menu JSON, and pushes `stock.changed` to the outlet room. Target: visible to customers within 60 s (HLD F9). Out-of-stock entries with `out_of_stock_until` in the past are treated as in stock at read time, so a nightly reset needs no job.

## 6. Integrations

Every vendor sits behind a port interface in the owning module’s `domain/ports.ts`, with one adapter per vendor in `infra/adapters`. Adapters share one HTTP wrapper that applies a timeout, retries with jittered backoff on network errors and 5xx (never on 4xx), a per-vendor circuit breaker (opens after 5 failures in 30 s, half-opens after 60 s), and a redacted request and response log.

### 6.1 Payments

```ts
interface PaymentProvider {
  createOrder(i: { orderId: string; amountPaise: number; linkedAccountId: string;
                   platformFeePaise: number }): Promise<{ providerOrderId: string }>;
  verifyCheckout(i: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
  parseWebhook(body: unknown): PaymentEvent;   // captured | failed | refund.processed | refund.failed
  fetchPayment(providerOrderId: string): Promise<PaymentStatus>;
  refund(i: { providerPaymentId: string; amountPaise: number; receipt: string }): Promise<{ providerRefundId: string }>;
  fetchSettlements(date: string): Promise<SettlementLine[]>;
}
```

Razorpay adapter notes: Orders API with auto-capture; Route transfers on the order (`transfers: [{ account: linkedAccountId, amount: total − platform fee }]`) so the restaurant is paid directly and our fee stays with us; refunds reverse the transfer in proportion (`reverse_all`). Webhook events used: `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`, `transfer.processed`. Whether Route fits the fee and refund model is HLD open question 1 and must be proven in the week 1 spike.

### 6.2 Delivery (3PL)

```ts
interface DeliveryProvider {
  readonly key: string;                        // 'shadowfax' | 'porter' | 'borzo' | 'rapido'
  quote(i: DeliveryRequest): Promise<{ feePaise: number; pickupEtaMin: number } | null>;
  createJob(i: DeliveryRequest & { clientRef: string }): Promise<{ partnerJobId: string; feePaise?: number }>;
  cancelJob(partnerJobId: string, reason: string): Promise<void>;
  getStatus(partnerJobId: string): Promise<DeliveryUpdate>;
  verifyWebhook(req: RawRequest): boolean;
  parseWebhook(body: unknown): DeliveryUpdate & { partnerJobId: string; eventId: string };
}

type DeliveryRequest = {
  pickup: { name: string; phone: string; address: string; lat: number; lng: number };
  drop:   { name: string; phone: string; address: string; lat: number; lng: number };
  orderValuePaise: number; codAmountPaise: number; itemsSummary: string; readyAt: Date;
};
type DeliveryUpdate = {
  status: 'assigned' | 'arrived_pickup' | 'picked_up' | 'delivered' | 'cancelled' | 'failed';
  rider?: { name: string; phoneMasked: string }; location?: { lat: number; lng: number };
  etaPickupAt?: Date; etaDropAt?: Date; trackingUrl?: string; reason?: string; at: Date;
};
```

Each adapter maps its partner’s status names to this enum and is tested with recorded sandbox payloads. Partner credentials are per platform (our account), not per brand, for the MVP; who pays the partner is HLD open question 2.

### 6.3 Notifications

```ts
interface PushProvider  { send(i: { brandId: string; tokens: string[]; title: string; body: string; data: Record<string,string> }): Promise<{ invalidTokens: string[] }>; }
interface SmsProvider   { send(i: { to: string; dltTemplateId: string; senderId: string; vars: string[] }): Promise<{ messageId: string }>; }
interface EmailProvider { send(i: { to: string; subject: string; html: string; attachments?: Attachment[] }): Promise<void>; }
```

FCM uses one Firebase project per brand app (service account per brand in Secrets Manager); invalid tokens are deleted. SMS goes through MSG91 or Gupshup with DLT template ids stored per template key. Templates live in a `notifications.templates` table: `key`, `channel`, `brand_id` (null = platform default), `dlt_template_id`, `body` with `{{var}}` slots.

| Template key | Channel | Sent on |
| --- | --- | --- |
| `otp` | SMS | Login |
| `order_confirmed` | Push, SMS fallback | `order.placed` |
| `order_accepted` | Push | `order.accepted` |
| `rider_assigned` | Push | `delivery.assigned` |
| `order_picked_up` | Push, SMS | `delivery.picked_up` (with tracking link) |
| `order_delivered` | Push | DELIVERED |
| `order_rejected` | Push, SMS | REJECTED or CANCELLED, with refund note |
| `refund_processed` | SMS | `refund.processed` |
| `outlet_missed_order` | SMS and IVR call | Accept alert timer |
| `rate_order` | Push | Rating timer |

Campaign sends are batched 500 per job, throttled per provider limit, and skip customers without marketing consent or inside quiet hours (9 PM to 9 AM IST).

### 6.4 Maps

Google Maps Platform: Places Autocomplete and the map pin on the client (restricted browser and app keys per brand domain and bundle id); Geocoding and Distance Matrix on the server. Distances for fees are cached in Redis by `(outletId, geohash7)` for 24 hours to keep cost down. The adapter interface (`geocode`, `distanceKm`) keeps Ola Maps a swap.

### 6.5 Invoices

On DELIVERED or COMPLETED the worker renders a GST invoice PDF (outlet name, GSTIN, FSSAI number, line items, CGST and SGST split) to S3 under `invoices/{brandId}/{yyyy}/{orderNumber}.pdf` and links it in the order page. Invoice numbers use a per-outlet, per-financial-year sequence.

### 6.6 POS (after MVP)

Not built in the MVP. A `PosProvider` port (`pushOrder`, `pullMenu`, `pullStock`) is reserved in the Orders and Catalogue modules so the Petpooja adapter in the fast-follow release plugs in as an `order.accepted` subscriber without changes to the order flow.

## 7. Auth, multi-tenancy and security

Isolation is enforced twice: the app scopes every query to the token’s brand, and PostgreSQL row-level security refuses any row from another brand even if the app forgets.

### 7.1 Tokens

Access tokens are JWTs signed with RS256 (keys in Secrets Manager, rotated every 90 days, `kid` in the header).

```json
{ "sub": "<customer or staff id>", "typ": "customer | staff", "bid": "<brand id or null for platform>",
  "roles": ["outlet_staff"], "oids": ["<outlet ids>"], "imp": "<impersonating staff id, optional>",
  "iat": 0, "exp": 0 }
```

A customer token is valid only for its brand: a token from brand A presented on brand B’s domain is rejected with 403. Refresh tokens are random 256-bit strings stored as SHA-256 hashes, single use, rotated on every refresh; reuse of a revoked token revokes the whole family.

### 7.2 Request pipeline

1. `TenantGuard` resolves the brand (host, header or token) and rejects suspended brands.
2. `AuthGuard` verifies the JWT and checks `bid` matches the resolved brand.
3. `RoleGuard` reads `@Roles(...)` on the route; `OutletScopeGuard` checks the `:outletId` or the order’s outlet is in `oids` for outlet roles.
4. `DbContextInterceptor` opens a transaction and runs `set local app.brand_id = '<bid>'` and `set local app.role = '<app | platform>'` before the handler, so every query in the request is scoped.

### 7.3 Row-level security

```sql
alter table orders.orders enable row level security;
alter table orders.orders force row level security;
create policy tenant_isolation on orders.orders
  using (brand_id = current_setting('app.brand_id', true)::uuid)
  with check (brand_id = current_setting('app.brand_id', true)::uuid);
-- same policy generated for every table with brand_id, by a migration helper
```

The API connects as role `app_user`, which owns no tables and cannot bypass RLS. Platform-wide reads (platform admin lists, the outbox relay, reconciliation, analytics roll-ups) use a separate `app_platform` role with `bypassrls`, available only to code in the `platform` route group and the worker, and every such route is audited. A CI test suite creates two brands and calls every endpoint with brand A’s token against brand B’s ids, expecting 403 or 404.

### 7.4 Roles and permissions

| Action | platform\_admin | platform\_support | brand\_owner | brand\_manager | outlet\_manager | outlet\_staff |
| --- | --- | --- | --- | --- | --- | --- |
| Onboard brand, change plan | yes | no | no | no | no | no |
| Edit menu and outlets | yes | no | yes | yes | no | no |
| Coupons and campaigns | yes | no | yes | yes | no | no |
| View reports | yes | yes | yes | yes | own outlet | no |
| Accept, reject, ready | yes | yes | no | no | own outlet | own outlet |
| Stock and outlet pause | yes | yes | yes | yes | own outlet | own outlet |
| Refund | yes | up to ₹2,000 | yes | yes | no | no |
| Manage staff | yes | no | yes | no | no | no |
| Force status, impersonate | yes | yes | no | no | no | no |

The support refund limit is a placeholder to confirm.

### 7.5 Other controls

- Webhook bodies are verified on the raw bytes before JSON parsing; replays are dropped by the `webhook_inbox` primary key.
- Phone numbers are masked (`98xxxxx210`) in console, logs and analytics; the full number is visible only to brand owners and managers in the customer view.
- Staff passwords use Argon2id; staff login always adds a phone OTP step.
- Impersonation tokens last 30 minutes, carry `imp`, show a banner in the admin, and every write under them is audited.
- File uploads go straight to S3 by presigned URL limited to `image/jpeg|png|webp` and 5 MB; a Lambda resizes to 3 sizes.
- DPDP: a data export request produces a JSON file of profile, addresses and orders within 7 days; a delete request anonymises the customer (section 3.6) and removes device tokens and addresses.

## 8. Events, jobs, caching and observability

Side effects never run inside the request: the request writes an outbox row, and the worker turns it into BullMQ jobs that retry until they succeed or land in a dead-letter queue.

### 8.1 Outbox relay

1. The relay loop in the worker runs every 200 ms: `select ... from platform.outbox where published_at is null order by id limit 200 for update skip locked`.
2. For each row it enqueues one BullMQ job per subscriber of that event type (job id `{outboxId}:{handler}`, so a re-run does not duplicate), then sets `published_at`.
3. Handlers must be idempotent: they check their own state (for example, a job already exists for this attempt) before acting.
4. Published rows older than 7 days are deleted nightly.

Event envelope (in `packages/contracts/events`):

```ts
type DomainEvent<T extends string, P> = {
  id: string; type: T; brandId: string; aggregateId: string;
  occurredAt: string; traceId: string; payload: P; version: 1;
};
```

### 8.2 Event catalogue

| Event | Emitted by | Subscribers |
| --- | --- | --- |
| `order.placed` | Orders | Realtime (outlet room), Notifications, Orders timers, Analytics |
| `order.accepted` | Orders | Delivery (schedule booking), Notifications, Realtime |
| `order.rejected`, `order.cancelled` | Orders | Payments (refund), CRM (release coupon), Delivery (cancel job), Notifications, Analytics |
| `order.ready` | Orders | Realtime, timers |
| `order.picked_up`, `order.delivered`, `order.completed` | Orders | Notifications, CRM (redeem coupon, customer stats), Invoices, Analytics |
| `payment.captured` | Payments | Orders (`markPaid`) |
| `payment.failed` | Payments | Notifications (retry prompt) |
| `refund.processed`, `refund.failed` | Payments | Notifications, Platform support queue (failed), Analytics |
| `delivery.assigned`, `delivery.picked_up`, `delivery.delivered`, `delivery.failed` | Delivery | Orders (`applyDeliveryUpdate`), Realtime (order room), Analytics |
| `delivery.exhausted` | Delivery | Realtime (outlet banner), Notifications (outlet SMS), support queue |
| `menu.updated`, `stock.changed` | Catalogue | Menu cache rebuild, Realtime |
| `outlet.status_changed` | Outlets | Menu cache rebuild, Realtime |
| `campaign.sent` | CRM | Analytics |

### 8.3 Queues

| Queue | Concurrency per worker task | Retry policy | Notes |
| --- | --- | --- | --- |
| `events` | 20 | 8 tries, exponential from 2 s | Outbox fan-out handlers |
| `timers` | 20 | 3 tries | Delayed jobs from 5.2 |
| `webhooks` | 10 | 10 tries over 1 hour | Processes `webhook_inbox` rows |
| `delivery` | 10 | 5 tries | Book, cancel, poll partner |
| `notify` | 20 | 5 tries | Transactional sends |
| `campaigns` | 2 | 3 tries | Batches of 500, provider throttles |
| `scheduled` | 1 | none | Repeatable: sweeper (1 min), reconciliation (06:00 IST), analytics MV refresh (15 min), retention cleanup (03:00 IST) |

Jobs that exhaust retries go to a dead-letter list shown in the platform admin with a replay button.

### 8.4 Caching

| Key | Value | TTL | Invalidated by |
| --- | --- | --- | --- |
| `brand:host:{host}` | brand id and settings | 5 min | `brand.updated` |
| `menu:{outletId}` | full menu JSON with version | none | `menu.updated`, `stock.changed`, `outlet.status_changed` |
| `zones:{brandId}` | outlet zones for quick pre-check | 10 min | zone write |
| `dist:{outletId}:{geohash7}` | distance km | 24 h | none |
| `otp:{requestId}` | hash, tries | 5 min | verify |
| `rl:*` | rate limit buckets | window | none |

The customer web app also caches the menu JSON at CloudFront for 30 s with `stale-while-revalidate`, purged on rebuild.

### 8.5 Error handling

- Domain errors are typed classes (`DomainError(code, httpStatus, details)`) mapped by one Nest exception filter to the error shape in 4.1; unknown errors return 500 with the trace id and go to Sentry.
- Vendor errors are wrapped as `ProviderError(vendor, retryable)`. Retryable ones are retried by the job queue; non-retryable ones fail the job and alert.
- Money paths never swallow errors: a failed refund or a captured payment on a cancelled order always lands in the support queue.

### 8.6 Observability

- OpenTelemetry SDK in api, worker and Next.js; the trace id is stored on every outbox event and job so one order’s trace spans request, worker, gateway and 3PL calls.
- Pino JSON logs with `traceId`, `brandId`, `outletId`, `orderId`; a redaction list strips phone, address, OTP and tokens.
- Metrics (Prometheus format, scraped by Grafana Cloud): HTTP rate, errors and p95 per route; queue depth and job age per queue; WebSocket connections; and business counters `orders_placed_total`, `payments_captured_total`, `order_accept_seconds`, `rider_assign_seconds`, `delivery_fallback_total{partner}`, `orders_stuck`.
- Alerts to on-call: payment success rate under 85% for 10 min; any order past its timer by 5 min; partner circuit open; outbox lag over 30 s; queue job age over 2 min; outlet console disconnected for 5 min during open hours (also SMS to outlet manager).

## 9. Testing, build order and open questions

### 9.1 Testing

| Layer | Tool | What must be covered before launch |
| --- | --- | --- |
| Unit | Vitest | Pricing table (at least 40 cases: modifiers, coupons, rounding, free delivery, packaging), state machine (every allowed and refused transition), coupon rules, fee rules |
| Integration | Vitest + Testcontainers (Postgres with PostGIS, Redis) | Each use case against a real database; RLS cross-brand suite on every endpoint; outbox relay; idempotent order and refund creation under 20 parallel calls |
| Contract | Recorded sandbox payloads per vendor | Each adapter maps every partner status; webhook signature checks pass and fail correctly |
| End to end | Playwright (web, console), Maestro (mobile) | Order to delivery with fake gateway and fake 3PL; auto-reject and refund; fallback partner; stock-out visible in under 60 s |
| Load | k6 | 300 orders a minute (10x MVP peak) and 3,000 menu reads a second for 30 min, p95 within the HLD targets |
| Security | OWASP ZAP in CI, third-party pen test | Before the first paying brand goes live |

A fake `PaymentProvider` and fake `DeliveryProvider` ship in the codebase for local runs, staging demos and end-to-end tests; the fake 3PL can be driven from the platform admin to assign, pick up, deliver or fail a job.

### 9.2 Build order

The order follows the HLD’s 16-week plan; each line ends with something demoable.

| Weeks | Backend modules | Frontends | Done when |
| --- | --- | --- | --- |
| 1 to 2 | Platform (db, outbox, RLS helper, idempotency), Identity, Tenant | Repo, CI, Terraform staging | Two test brands isolated; cross-brand suite green; vendor spikes written up |
| 3 to 4 | Catalogue, Outlets and zones | Admin: menu and outlets | Menu with modifiers and outlet overrides served from cache |
| 5 to 6 | Pricing and quotes, customer OTP | Web: brand theming, menu, cart, login | Signed quote matches 40 pricing cases |
| 7 to 8 | Orders state machine, Payments (Razorpay), timers | Web: checkout, order page; Console: inbox, accept, reject | Paid test order reaches the console in under 5 s; auto-reject refunds |
| 9 | Delivery with first 3PL adapter, realtime tracking | Console: ready, own rider; web tracking | Sandbox order delivered end to end |
| 10 to 11 | Second 3PL adapter and fallback, Notifications, CRM coupons | Admin: coupons, staff | Fallback partner books after timeout; push and SMS fire on each status |
| 12 | Segments and campaigns, Analytics tables, invoices | Admin: reports, campaigns; Mobile: per-brand builds | Reports match order data for a test week |
| 13 to 14 | Hardening: load test, pen test fixes, alerts, runbooks, platform admin support tools | Console offline handling | k6 targets met; every alert tested |
| 15 to 16 | Pilot support | Store submissions | 2 to 3 pilot brands live on web |

### 9.3 Open questions

These come on top of the HLD’s six open questions (gateway, 3PL partners and payment model, native apps timing, custom domains, second POS, customer support owner), which still apply.

- [ ] Is GST on the delivery fee charged by the restaurant, by the 3PL, or not at all for our model? Changes pricing step 6 and the invoice layout.
- [ ] What refund limit should platform support have without a brand’s approval? (Placeholder ₹2,000.)
- [ ] Should customer accounts be shared across brands later (one login, separate consent), or stay strictly per brand? The schema assumes per brand.
- [ ] Do pilot outlets need a printed KOT (kitchen order ticket) from the tablet in the MVP? It needs a Bluetooth or network printer integration in the console.
- [ ] What accept timeout and rider assign timeout should each pilot use? Defaults are 180 s and 300 s.
- [ ] Are scheduled orders paid at order time (current design) or at the slot?
