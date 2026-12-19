-- Push tokens and message templates (LLD 3.3, 6.3).
create table crm.device_tokens (
  token text primary key, brand_id uuid not null references tenant.brands, customer_id uuid references crm.customers,
  platform text check (platform in ('android','ios','web')), last_seen_at timestamptz
);
create index on crm.device_tokens (customer_id);
select platform.enable_tenant_rls('crm.device_tokens');

-- brand_id null is the platform default; a brand row overrides it. Brands read the defaults and their own rows only.
-- No FK on brand_id so test resets (truncate brands cascade) keep the seeded defaults.
create table notifications.templates (
  id uuid primary key default gen_random_uuid(), key text not null, channel text not null check (channel in ('push','sms','call')),
  brand_id uuid, dlt_template_id text, title text, body text not null
);
alter table notifications.templates enable row level security;
alter table notifications.templates force row level security;
create policy tenant_isolation on notifications.templates
  using (brand_id is null or brand_id = nullif(current_setting('app.brand_id', true), '')::uuid)
  with check (brand_id = nullif(current_setting('app.brand_id', true), '')::uuid);
create unique index on notifications.templates (key, channel, coalesce(brand_id, '00000000-0000-0000-0000-000000000000'));

-- shortcut: placeholder DLT ids until the brand's DLT templates are registered with the SMS provider (T40 open item).
insert into notifications.templates (key, channel, dlt_template_id, title, body) values
  ('order_confirmed', 'push', null, 'Order confirmed', 'Order #{{number}} is placed. We will tell you when the kitchen accepts it.'),
  ('order_confirmed', 'sms', 'DLT_ORDER_CONFIRMED', null, 'Your order #{{number}} is placed.'),
  ('order_accepted', 'push', null, 'Order accepted', 'The kitchen is preparing order #{{number}}.'),
  ('rider_assigned', 'push', null, 'Rider assigned', '{{rider}} will deliver order #{{number}}.'),
  ('order_picked_up', 'push', null, 'On the way', 'Order #{{number}} is on the way. Track it: {{tracking}}'),
  ('order_picked_up', 'sms', 'DLT_ORDER_PICKED_UP', null, 'Order #{{number}} is on the way. Track: {{tracking}}'),
  ('order_delivered', 'push', null, 'Delivered', 'Order #{{number}} is delivered. Enjoy your meal.'),
  ('order_rejected', 'push', null, 'Order cancelled', 'Order #{{number}} was cancelled. {{refund}}'),
  ('order_rejected', 'sms', 'DLT_ORDER_CANCELLED', null, 'Order #{{number}} was cancelled. {{refund}}'),
  ('refund_processed', 'sms', 'DLT_REFUND_PROCESSED', null, 'Refund of Rs {{amount}} for order #{{number}} is processed.'),
  ('outlet_missed_order', 'sms', 'DLT_OUTLET_MISSED', null, 'Order #{{number}} is waiting to be accepted.'),
  ('outlet_missed_order', 'call', null, null, 'You have a new order waiting. Please open the outlet console.'),
  ('delivery_exhausted', 'sms', 'DLT_DELIVERY_EXHAUSTED', null, 'No rider found for order #{{number}}. Send your own rider.');
