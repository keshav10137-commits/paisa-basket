-- Phase 7 Price Monitoring Record & Notification Retry Enhancements

create table if not exists public.price_monitoring_records (
  id uuid primary key default gen_random_uuid(),
  product_id text not null,
  retailer_id text not null,
  retailer_name text not null,
  product_name text not null,
  latest_price_paise integer not null check (latest_price_paise >= 0),
  previous_price_paise integer check (previous_price_paise >= 0),
  lowest_price_paise integer not null check (lowest_price_paise >= 0),
  target_price_paise integer check (target_price_paise > 0),
  available boolean not null default true,
  last_event_id text not null,
  last_checked_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, retailer_id)
);

create index if not exists idx_price_monitoring_records_checked
  on public.price_monitoring_records (last_checked_at desc);

alter table public.notification_logs
  add column if not exists next_retry_at timestamptz;

create index if not exists idx_notification_logs_retry
  on public.notification_logs (status, next_retry_at);

alter table public.price_monitoring_records enable row level security;
revoke all on public.price_monitoring_records from anon;
grant select on public.price_monitoring_records to anon, authenticated;

drop policy if exists "price_monitoring_public_read" on public.price_monitoring_records;
create policy "price_monitoring_public_read"
  on public.price_monitoring_records
  for select
  to anon, authenticated
  using (true);
