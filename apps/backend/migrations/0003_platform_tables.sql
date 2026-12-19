create table platform.outbox (
  id bigserial primary key,
  brand_id uuid,
  type text not null,
  aggregate_id uuid not null,
  payload jsonb not null,
  trace_id text,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index on platform.outbox (id) where published_at is null;
select platform.enable_tenant_rls('platform.outbox');

-- Background jobs, used in place of BullMQ: the API on Vercel enqueues them in the same transaction
-- as its writes, and the worker on the container host polls them (src/modules/platform/jobs.ts).
create table platform.jobs (
  id text primary key,                              -- deterministic: {outboxId}:{handler} or {orderId}:pay
  handler text not null,
  payload jsonb not null,
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  max_attempts int not null,
  locked_until timestamptz,
  last_error text,
  done_at timestamptz,
  dead_at timestamptz,                              -- dead-letter list: dead_at is not null
  trace_id text,
  created_at timestamptz not null default now()
);
create index jobs_due on platform.jobs (run_at) where done_at is null and dead_at is null;
-- Jobs are written by the API (timers) and run by app_platform; no brand data is read through this table.
revoke all on platform.jobs from app_user;
grant select, insert, update on platform.jobs to app_user;

create table platform.idempotency_keys (
  scope text not null,                              -- {brandId}:{route}
  key text not null,
  request_hash text not null,
  response jsonb,
  status_code int,
  expires_at timestamptz not null,
  primary key (scope, key)
);

create table platform.webhook_inbox (
  provider text not null,
  event_id text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  primary key (provider, event_id)
);

create table audit.audit_log (
  id bigserial primary key,
  brand_id uuid,
  actor_id uuid not null,
  actor_role text not null,
  action text not null,
  target_type text,
  target_id text,
  before jsonb,
  after jsonb,
  ip inet,
  at timestamptz not null default now()
);
select platform.enable_tenant_rls('audit.audit_log');
revoke update, delete on audit.audit_log from app_user;
