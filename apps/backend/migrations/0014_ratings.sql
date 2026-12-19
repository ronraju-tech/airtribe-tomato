-- One rating per delivered or collected order (LLD 4.3).
create table orders.ratings (
  order_id uuid primary key references orders.orders, brand_id uuid not null references tenant.brands,
  customer_id uuid not null, stars int not null check (stars between 1 and 5), comment text,
  created_at timestamptz not null default now()
);
select platform.enable_tenant_rls('orders.ratings');

insert into notifications.templates (key, channel, title, body) values
  ('rate_order', 'push', 'How was it?', 'Rate order #{{number}} in a tap.');
