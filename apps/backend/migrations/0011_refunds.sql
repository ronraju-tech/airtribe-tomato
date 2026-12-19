-- Gateway refunds (LLD 3.4, 5.5).
create table payments.refunds (
  id uuid primary key, brand_id uuid not null references tenant.brands, payment_id uuid not null references payments.payments,
  order_id uuid not null, amount_paise bigint not null check (amount_paise > 0), reason text not null,
  actor_type text not null, actor_id text, provider_refund_id text unique,
  status text not null check (status in ('requested','processed','failed')),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index on payments.refunds (order_id);
select platform.enable_tenant_rls('payments.refunds');
