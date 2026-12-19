-- Extensions, one schema per module, database roles and the RLS helper (LLD 3, 7.3).
create extension if not exists postgis;

create schema if not exists platform;
create schema if not exists tenant;
create schema if not exists identity;
create schema if not exists outlets;
create schema if not exists catalogue;
create schema if not exists crm;
create schema if not exists orders;
create schema if not exists payments;
create schema if not exists delivery;
create schema if not exists notifications;
create schema if not exists analytics;
create schema if not exists audit;

-- app_user: the API's role. Owns nothing, cannot bypass RLS.
-- app_platform: platform admin routes and background jobs. Bypasses RLS; every such route is audited.
do $$ begin
  if not exists (select from pg_roles where rolname = 'app_user') then create role app_user login; end if;
  if not exists (select from pg_roles where rolname = 'app_platform') then create role app_platform login bypassrls; end if;
end $$;

-- Tenant data: both roles. Identity is auth infrastructure and is only reached through app_platform.
do $$ declare s text; begin
  foreach s in array array['platform','tenant','outlets','catalogue','crm','orders','payments','delivery','notifications','analytics','audit'] loop
    execute format('grant usage on schema %I to app_user, app_platform', s);
    execute format('alter default privileges in schema %I grant select, insert, update, delete on tables to app_user, app_platform', s);
    execute format('alter default privileges in schema %I grant usage, select on sequences to app_user, app_platform', s);
  end loop;
  execute 'grant usage on schema identity to app_platform';
  execute 'alter default privileges in schema identity grant select, insert, update, delete on tables to app_platform';
end $$;

-- Every table with brand_id gets this policy. A missing app.brand_id matches nothing.
create or replace function platform.enable_tenant_rls(t regclass, col text default 'brand_id') returns void
language plpgsql as $$
begin
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format('drop policy if exists tenant_isolation on %s', t);
  execute format(
    'create policy tenant_isolation on %s using (%I = nullif(current_setting(''app.brand_id'', true), '''')::uuid) with check (%I = nullif(current_setting(''app.brand_id'', true), '''')::uuid)',
    t, col, col);
end $$;
