-- Rider jobs with 3PL partners (LLD 3.4, 5.4).
create table delivery.jobs (
  id uuid primary key, brand_id uuid not null references tenant.brands, order_id uuid not null references orders.orders,
  outlet_id uuid not null, partner text not null, partner_job_id text, attempt int not null,
  status text not null check (status in ('requested','assigned','arrived_pickup','picked_up','delivered','cancelled','failed')),
  quoted_fee_paise bigint, final_fee_paise bigint,
  rider_name text, rider_phone_masked text, tracking_url text,
  eta_pickup_at timestamptz, eta_drop_at timestamptz, failure_reason text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (partner, partner_job_id),
  unique (order_id, attempt)
);
create unique index one_active_job on delivery.jobs (order_id)
  where status in ('requested','assigned','arrived_pickup','picked_up');
select platform.enable_tenant_rls('delivery.jobs');

-- Plain lat/lng rather than geography: nothing queries these spatially yet. Dropped after 30 days by a nightly job.
create table delivery.rider_locations (
  job_id uuid not null references delivery.jobs, brand_id uuid not null references tenant.brands,
  lat double precision not null, lng double precision not null, at timestamptz not null
);
create index on delivery.rider_locations (job_id, at desc);
select platform.enable_tenant_rls('delivery.rider_locations');
