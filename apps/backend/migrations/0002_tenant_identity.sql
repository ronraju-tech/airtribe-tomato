create table tenant.brands (
  id uuid primary key,
  slug text unique not null,
  name text not null,
  plan text not null check (plan in ('starter','growth','chain')),
  status text not null default 'onboarding' check (status in ('onboarding','live','suspended')),
  theme jsonb not null default '{}',
  settings jsonb not null default '{}',
  gateway_account_id text,
  order_seq bigint not null default 100000,
  order_prefix text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- brands has no brand_id column; its own id is the tenant key.
select platform.enable_tenant_rls('tenant.brands', 'id');

create table tenant.brand_domains (
  host text primary key,
  brand_id uuid not null references tenant.brands,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
select platform.enable_tenant_rls('tenant.brand_domains');

create table tenant.feature_flags (
  brand_id uuid not null references tenant.brands,
  key text not null,
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (brand_id, key)
);
select platform.enable_tenant_rls('tenant.feature_flags');

create table identity.staff_users (
  id uuid primary key,
  email text unique,
  phone text unique,
  password_hash text,
  name text not null,
  status text not null default 'active' check (status in ('active','disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table identity.staff_roles (
  id uuid primary key,
  staff_id uuid not null references identity.staff_users,
  brand_id uuid references tenant.brands,           -- null only for platform roles
  outlet_id uuid,                                   -- set for outlet roles
  role text not null check (role in ('platform_admin','platform_support','brand_owner','brand_manager','outlet_manager','outlet_staff')),
  created_at timestamptz not null default now(),
  check ((role like 'platform_%') = (brand_id is null)),
  check ((role like 'outlet_%') = (outlet_id is not null))
);
-- The LLD's composite primary key cannot hold null brand or outlet ids, so uniqueness is an index.
create unique index staff_roles_unique on identity.staff_roles (staff_id, coalesce(brand_id, '00000000-0000-0000-0000-000000000000'), coalesce(outlet_id, '00000000-0000-0000-0000-000000000000'), role);

create table identity.refresh_tokens (
  id uuid primary key,
  family_id uuid not null,                          -- reuse of a revoked token revokes the family
  subject_type text not null check (subject_type in ('customer','staff')),
  subject_id uuid not null,
  brand_id uuid,
  token_hash text not null unique,
  device_id text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index on identity.refresh_tokens (family_id);
