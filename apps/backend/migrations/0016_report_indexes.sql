-- Reports filter by brand and IST date range (LLD 4.5).
create index on orders.orders (brand_id, created_at);
create index on delivery.jobs (brand_id, created_at);
