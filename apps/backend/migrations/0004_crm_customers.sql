create table crm.customers (
  id uuid primary key,
  brand_id uuid not null references tenant.brands,
  phone text not null,
  name text,
  email text,
  marketing_consent boolean not null default false,
  consent_at timestamptz,
  order_count int not null default 0,
  last_order_at timestamptz,
  lifetime_paise bigint not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, phone)
);
select platform.enable_tenant_rls('crm.customers');
