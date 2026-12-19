-- Coupons and redemptions (LLD 3, crm) and signed quotes (LLD 5.5). Coupon admin screens come with the CRM phase.
create table crm.coupons (
  id uuid primary key, brand_id uuid not null references tenant.brands, code text not null,
  kind text not null check (kind in ('flat','percent','free_delivery')),
  value int not null,                       -- paise for flat, basis points for percent
  max_discount_paise bigint, min_order_paise bigint not null default 0,
  starts_at timestamptz, ends_at timestamptz,
  total_limit int, per_customer_limit int not null default 1, used_count int not null default 0,
  first_order_only boolean not null default false, outlet_ids uuid[],
  status text not null default 'active', unique (brand_id, code)
);
select platform.enable_tenant_rls('crm.coupons');

create table crm.redemptions (
  id uuid primary key, brand_id uuid not null, coupon_id uuid not null references crm.coupons, customer_id uuid not null,
  order_id uuid not null unique, discount_paise bigint not null,
  status text not null check (status in ('held','redeemed','released'))
);
create index on crm.redemptions (coupon_id, customer_id);
select platform.enable_tenant_rls('crm.redemptions');

create table orders.quotes (
  id uuid primary key, brand_id uuid not null references tenant.brands, outlet_id uuid not null, customer_id uuid,
  payload jsonb not null,                   -- full priced cart and request
  total_paise bigint not null, expires_at timestamptz not null, used_at timestamptz
);
select platform.enable_tenant_rls('orders.quotes');
