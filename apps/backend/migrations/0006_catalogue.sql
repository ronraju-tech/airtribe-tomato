create table catalogue.categories (
  id uuid primary key, brand_id uuid not null references tenant.brands, name text not null,
  sort int not null default 0, archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select platform.enable_tenant_rls('catalogue.categories');

create table catalogue.items (
  id uuid primary key, brand_id uuid not null references tenant.brands, category_id uuid references catalogue.categories,
  name text not null, description text, base_price_paise bigint not null check (base_price_paise >= 0),
  tax_rate_bp int not null default 500,
  packaging_paise bigint not null default 0,
  veg_type text check (veg_type in ('veg','non_veg','egg')),
  photo_key text, tags text[] not null default '{}',
  sort int not null default 0, archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on catalogue.items (brand_id, category_id);
select platform.enable_tenant_rls('catalogue.items');

create table catalogue.modifier_groups (
  id uuid primary key, brand_id uuid not null references tenant.brands, name text not null,
  min_select int not null default 0, max_select int not null default 1,
  check (min_select >= 0 and max_select >= min_select and max_select >= 1)
);
select platform.enable_tenant_rls('catalogue.modifier_groups');

create table catalogue.modifiers (
  id uuid primary key, brand_id uuid not null, group_id uuid not null references catalogue.modifier_groups on delete cascade,
  name text not null, price_paise bigint not null default 0 check (price_paise >= 0), sort int not null default 0
);
select platform.enable_tenant_rls('catalogue.modifiers');

create table catalogue.item_modifier_groups (
  item_id uuid references catalogue.items, group_id uuid references catalogue.modifier_groups on delete cascade,
  brand_id uuid not null, sort int not null default 0, primary key (item_id, group_id)
);
select platform.enable_tenant_rls('catalogue.item_modifier_groups');

create table catalogue.outlet_items (
  outlet_id uuid not null references outlets.outlets, item_id uuid references catalogue.items, brand_id uuid not null,
  price_override_paise bigint check (price_override_paise >= 0), available boolean not null default true,
  out_of_stock_until timestamptz,
  primary key (outlet_id, item_id)
);
select platform.enable_tenant_rls('catalogue.outlet_items');

create table catalogue.outlet_modifiers (
  outlet_id uuid not null references outlets.outlets, modifier_id uuid references catalogue.modifiers on delete cascade, brand_id uuid not null,
  out_of_stock_until timestamptz, primary key (outlet_id, modifier_id)
);
select platform.enable_tenant_rls('catalogue.outlet_modifiers');
