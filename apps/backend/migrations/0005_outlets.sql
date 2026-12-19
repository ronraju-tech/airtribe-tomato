create table outlets.outlets (
  id uuid primary key,
  brand_id uuid not null references tenant.brands,
  name text not null,
  address text not null,
  location geography(Point, 4326) not null,
  phone text,
  gstin text not null,
  fssai_no text not null,
  status text not null default 'closed' check (status in ('open','paused','closed')),
  paused_until timestamptz,
  prep_time_default_min int not null default 20,
  delivery_mode text not null default '3pl' check (delivery_mode in ('3pl','own')),
  primary_partner text,
  fallback_partner text,
  rider_assign_timeout_s int not null default 300,
  cod_enabled boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on outlets.outlets (brand_id);
select platform.enable_tenant_rls('outlets.outlets');

create table outlets.outlet_hours (
  outlet_id uuid not null references outlets.outlets,
  brand_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),   -- 0 = Sunday, in IST
  opens time not null,
  closes time not null                                          -- closes <= opens means past midnight
);
create index on outlets.outlet_hours (outlet_id);
select platform.enable_tenant_rls('outlets.outlet_hours');

create table outlets.delivery_zones (
  id uuid primary key,
  brand_id uuid not null,
  outlet_id uuid not null references outlets.outlets,
  name text,
  area geography(Polygon, 4326) not null,
  fee_rule jsonb not null,                    -- {base_paise, per_km_paise, included_km, free_above_paise}
  min_order_paise bigint not null default 0,
  priority int not null default 0,
  created_at timestamptz not null default now()
);
create index on outlets.delivery_zones using gist (area);
select platform.enable_tenant_rls('outlets.delivery_zones');
