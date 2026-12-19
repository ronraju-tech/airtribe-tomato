-- Segments and campaigns (LLD 3.3, 6.3).
create table crm.segments (
  id uuid primary key, brand_id uuid not null references tenant.brands, name text not null,
  rules jsonb not null                      -- {minOrders, inactiveDays}
);
select platform.enable_tenant_rls('crm.segments');

create table crm.campaigns (
  id uuid primary key, brand_id uuid not null references tenant.brands, name text not null,
  segment_id uuid not null references crm.segments,
  channel text not null check (channel in ('push','sms')), template_key text not null, vars jsonb not null default '{}',
  coupon_id uuid references crm.coupons, scheduled_at timestamptz,
  status text not null default 'draft' check (status in ('draft','scheduled','sending','sent','cancelled')),
  stats jsonb not null default '{}',        -- targeted, batches, batchesDone
  created_at timestamptz not null default now()
);
select platform.enable_tenant_rls('crm.campaigns');

-- One row per customer per campaign: makes batch retries safe and carries SMS delivery receipts.
create table crm.campaign_messages (
  campaign_id uuid not null references crm.campaigns, customer_id uuid not null, brand_id uuid not null references tenant.brands,
  message_id text, status text not null check (status in ('sent','delivered','failed','skipped')),
  sent_at timestamptz not null default now(),
  primary key (campaign_id, customer_id)
);
create index on crm.campaign_messages (message_id);
select platform.enable_tenant_rls('crm.campaign_messages');

-- Platform default promo templates; a brand overrides them with its own DLT-registered ones.
insert into notifications.templates (key, channel, title, body, dlt_template_id) values
  ('promo_offer', 'push', '{{brandName}}', '{{message}}', null),
  ('promo_offer', 'sms', null, '{{brandName}}: {{message}} Code {{couponCode}}. Reply STOP to opt out', 'DLT_PROMO_OFFER');
