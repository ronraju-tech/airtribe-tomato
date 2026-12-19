-- Gateway payments for online orders (LLD 3.4). Refunds and settlements come with T30 and the finance phase.
create table payments.payments (
  id uuid primary key, brand_id uuid not null references tenant.brands, order_id uuid not null references orders.orders,
  provider text not null default 'razorpay', provider_order_id text unique, provider_payment_id text unique,
  method text, amount_paise bigint not null,
  status text not null check (status in ('created','authorized','captured','failed')),
  failure_code text, captured_at timestamptz,
  created_at timestamptz not null default now()
);
create index on payments.payments (order_id);
select platform.enable_tenant_rls('payments.payments');
