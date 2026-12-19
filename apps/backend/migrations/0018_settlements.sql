-- Gateway settlement lines and the daily reconciliation (LLD 3.4, T50). brand_id is null when a line names no payment we know.
create table payments.settlement_lines (
  id uuid primary key, brand_id uuid references tenant.brands,
  settled_on date not null, provider_settlement_id text,
  kind text not null, provider_entity_id text not null,
  amount_paise bigint not null, fee_paise bigint not null default 0,
  payment_id uuid references payments.payments, refund_id uuid references payments.refunds,
  matched boolean not null, mismatch text check (mismatch in ('unknown','amount','not_captured','other')),
  created_at timestamptz not null default now(),
  unique (kind, provider_entity_id)
);
create index on payments.settlement_lines (settled_on);
create index on payments.settlement_lines (payment_id);
select platform.enable_tenant_rls('payments.settlement_lines');
