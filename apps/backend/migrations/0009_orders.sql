-- Orders, their lines and status history (LLD 3.4, 5.1).
create table orders.orders (
  id uuid primary key, brand_id uuid not null references tenant.brands, outlet_id uuid not null, customer_id uuid not null,
  number text not null,                     -- MZ-104233, unique per brand
  type text not null check (type in ('delivery','takeaway')),
  status text not null check (status in ('PENDING_PAYMENT','PLACED','ACCEPTED','RIDER_ASSIGNED','READY','PICKED_UP','DELIVERED','COMPLETED','CANCELLED','REJECTED')),
  scheduled_for timestamptz,
  payment_method text not null check (payment_method in ('online','cod')),
  address_snapshot jsonb,
  subtotal_paise bigint not null, discount_paise bigint not null default 0,
  packaging_paise bigint not null default 0, delivery_fee_paise bigint not null default 0,
  tax_paise bigint not null, total_paise bigint not null,
  quote_id uuid not null, coupon_id uuid,
  prep_time_min int, accepted_at timestamptz, ready_at timestamptz,
  completed_at timestamptz, cancel_reason text, cancelled_by text,
  customer_note text, idempotency_key text not null,
  version int not null default 0,
  created_at timestamptz not null default now(),
  unique (brand_id, number), unique (brand_id, idempotency_key)
);
create index on orders.orders (outlet_id, status) where status not in ('DELIVERED','COMPLETED','CANCELLED','REJECTED');
create index on orders.orders (brand_id, customer_id, created_at desc);
select platform.enable_tenant_rls('orders.orders');

create table orders.order_items (
  id uuid primary key, brand_id uuid not null, order_id uuid not null references orders.orders,
  item_id uuid not null, name text not null, unit_price_paise bigint not null,
  modifiers jsonb not null default '[]',    -- [{id,name,pricePaise}]
  qty int not null check (qty > 0), tax_rate_bp int not null, line_total_paise bigint not null
);
create index on orders.order_items (order_id);
select platform.enable_tenant_rls('orders.order_items');

create table orders.order_events (
  id bigserial primary key, brand_id uuid not null, order_id uuid not null,
  from_status text, to_status text not null,
  actor_type text not null check (actor_type in ('customer','staff','system','partner','gateway')),
  actor_id text, reason text, at timestamptz not null default now()
);
create index on orders.order_events (order_id, id);
select platform.enable_tenant_rls('orders.order_events');
