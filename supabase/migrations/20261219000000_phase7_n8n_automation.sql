-- Phase 7: n8n Automation, Price Monitoring, Price Alerts, Notification Logs & Execution Logs

create table if not exists public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  product_id text not null,
  offer_id text not null,
  retailer_id text not null,
  retailer_name text not null,
  product_name text not null,
  category text,
  price_paise integer not null check (price_paise >= 0),
  previous_price_paise integer check (previous_price_paise >= 0),
  price_delta_paise integer not null default 0,
  available boolean not null default true,
  source text not null default 'catalog',
  recorded_at timestamptz not null default now()
);

create index if not exists idx_product_price_history_offer_time
  on public.product_price_history (offer_id, recorded_at desc);

create index if not exists idx_product_price_history_product_retailer
  on public.product_price_history (product_id, retailer_id, recorded_at desc);

create table if not exists public.product_price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  product_id text not null,
  offer_id text,
  retailer_id text,
  product_name text not null,
  target_price_paise integer not null check (target_price_paise > 0),
  email_enabled boolean not null default true,
  recipient_email text not null,
  status text not null default 'active' check (status in ('active', 'triggered', 'paused', 'expired')),
  last_triggered_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, product_id)
);

create index if not exists idx_product_price_alerts_status_product
  on public.product_price_alerts (status, product_id);

create index if not exists idx_product_price_alerts_user_created
  on public.product_price_alerts (user_id, created_at desc);

create table if not exists public.automation_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique,
  event_type text not null,
  user_id uuid,
  order_id uuid references public.grocery_orders(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'dispatched', 'completed', 'failed')),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  payload jsonb not null default '{}'::jsonb,
  last_error text,
  dispatched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_automation_events_status_created
  on public.automation_events (status, created_at desc);

create index if not exists idx_automation_events_order
  on public.automation_events (order_id);

create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  alert_id uuid references public.product_price_alerts(id) on delete set null,
  order_id uuid references public.grocery_orders(id) on delete set null,
  channel text not null default 'email',
  notification_type text not null,
  dedupe_key text not null unique,
  recipient_email text not null,
  subject text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0,
  provider_message_id text,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_notification_logs_user_created
  on public.notification_logs (user_id, created_at desc);

create index if not exists idx_notification_logs_status_created
  on public.notification_logs (status, created_at desc);

create table if not exists public.workflow_execution_logs (
  id uuid primary key default gen_random_uuid(),
  execution_id text not null unique,
  workflow_name text not null,
  trigger_type text not null default 'webhook',
  status text not null check (status in ('started', 'succeeded', 'failed')),
  duration_ms integer,
  summary jsonb,
  error_message text,
  executed_at timestamptz not null default now()
);

create index if not exists idx_workflow_execution_logs_name_time
  on public.workflow_execution_logs (workflow_name, executed_at desc);

-- Row Level Security
alter table public.product_price_history enable row level security;
alter table public.product_price_alerts enable row level security;
alter table public.automation_events enable row level security;
alter table public.notification_logs enable row level security;
alter table public.workflow_execution_logs enable row level security;

revoke all on public.product_price_history from anon;
revoke all on public.product_price_alerts from anon;
revoke all on public.automation_events from anon;
revoke all on public.notification_logs from anon;
revoke all on public.workflow_execution_logs from anon;

grant select on public.product_price_history to anon, authenticated;
grant select, insert, update, delete on public.product_price_alerts to authenticated;
grant select on public.automation_events to authenticated;
grant select on public.notification_logs to authenticated;

drop policy if exists "price_history_public_read" on public.product_price_history;
create policy "price_history_public_read"
  on public.product_price_history
  for select
  to anon, authenticated
  using (true);

drop policy if exists "price_alerts_own_select" on public.product_price_alerts;
create policy "price_alerts_own_select"
  on public.product_price_alerts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "price_alerts_own_insert" on public.product_price_alerts;
create policy "price_alerts_own_insert"
  on public.product_price_alerts
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "price_alerts_own_update" on public.product_price_alerts;
create policy "price_alerts_own_update"
  on public.product_price_alerts
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "price_alerts_own_delete" on public.product_price_alerts;
create policy "price_alerts_own_delete"
  on public.product_price_alerts
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "automation_events_own_select" on public.automation_events;
create policy "automation_events_own_select"
  on public.automation_events
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "notification_logs_own_select" on public.notification_logs;
create policy "notification_logs_own_select"
  on public.notification_logs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);
