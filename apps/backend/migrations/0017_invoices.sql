-- GST invoices (LLD 6.5). Numbers run per outlet per financial year (April to March, IST).
create table orders.invoice_counters (
  outlet_id uuid not null, fy text not null, brand_id uuid not null references tenant.brands, last_seq int not null,
  primary key (outlet_id, fy)
);
select platform.enable_tenant_rls('orders.invoice_counters');

create table orders.invoices (
  order_id uuid primary key references orders.orders, brand_id uuid not null references tenant.brands, outlet_id uuid not null,
  number text not null, fy text not null, seq int not null,
  snapshot jsonb not null,                  -- outlet, address and priced lines as issued; the PDF renders from this alone
  issued_at timestamptz not null default now(),
  unique (outlet_id, fy, seq)
);
select platform.enable_tenant_rls('orders.invoices');
