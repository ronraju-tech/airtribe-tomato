-- Saved customer addresses (LLD 3.3). Orders keep their own address snapshot, so deleting a row here is safe.
create table crm.addresses (
  id uuid primary key, brand_id uuid not null references tenant.brands,
  customer_id uuid not null references crm.customers on delete cascade,
  label text, line1 text not null, line2 text, landmark text, pincode text,
  location geography(Point,4326) not null,
  created_at timestamptz not null default now()
);
create index on crm.addresses (customer_id);
select platform.enable_tenant_rls('crm.addresses');
