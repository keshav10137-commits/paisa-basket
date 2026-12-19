-- Zepto MCP & extensible retailer integration tables.
-- Enforces per-user RLS isolation; OAuth tokens and PKCE verifiers are stored AES-256-GCM encrypted server-side.

create table if not exists public.retailer_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  retailer text not null check (char_length(retailer) between 2 and 40),
  status text not null default 'disconnected' check (status in ('disconnected', 'connected', 'expired', 'error')),
  external_account_ref text,
  oauth_client_id text,
  encrypted_access_token text,
  encrypted_refresh_token text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  discovered_tools jsonb not null default '[]'::jsonb,
  last_error text,
  connected_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, retailer)
);

create index if not exists retailer_connections_user_idx
  on public.retailer_connections (user_id, retailer);

create table if not exists public.retailer_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  retailer text not null check (char_length(retailer) between 2 and 40),
  code_verifier_encrypted text not null,
  oauth_client_id text not null,
  oauth_client_secret_encrypted text,
  redirect_uri text not null,
  next_path text not null default '/zepto',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists retailer_oauth_states_user_idx
  on public.retailer_oauth_states (user_id, expires_at);

create table if not exists public.retailer_product_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  retailer text not null,
  query text not null check (char_length(query) between 1 and 200),
  category text,
  location_label text,
  result_count integer not null default 0 check (result_count >= 0),
  status text not null default 'ok',
  searched_at timestamptz not null default now()
);

create index if not exists retailer_product_searches_user_idx
  on public.retailer_product_searches (user_id, searched_at desc);

create table if not exists public.retailer_product_mappings (
  id uuid primary key default gen_random_uuid(),
  retailer text not null,
  retailer_product_id text not null,
  paisabasket_product_id text,
  product_name text not null,
  brand text not null,
  quantity integer not null check (quantity > 0),
  unit text not null check (unit in ('g', 'ml', 'pcs')),
  last_price_paise integer not null check (last_price_paise >= 0),
  available boolean not null default true,
  last_verified_at timestamptz not null default now(),
  unique (retailer, retailer_product_id)
);

create index if not exists retailer_product_mappings_lookup_idx
  on public.retailer_product_mappings (retailer, paisabasket_product_id);

create table if not exists public.retailer_carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  retailer text not null,
  external_cart_id text,
  cart_snapshot jsonb not null default '{}'::jsonb,
  total_paise integer not null default 0 check (total_paise >= 0),
  synced_at timestamptz not null default now(),
  unique (user_id, retailer)
);

create table if not exists public.retailer_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  retailer text not null,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  external_order_id text,
  status text not null check (status in ('pending_confirmation', 'placed', 'payment_required', 'confirmed', 'delivered', 'cancelled', 'failed')),
  payment_method text not null check (payment_method in ('upi', 'card', 'cod', 'wallet', 'upi_reserve')),
  payment_action_url text,
  expected_total_paise integer not null check (expected_total_paise >= 0),
  confirmed_total_paise integer not null check (confirmed_total_paise >= 0),
  items jsonb not null default '[]'::jsonb,
  confirmed_by_user_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, retailer, idempotency_key)
);

create index if not exists retailer_orders_user_idx
  on public.retailer_orders (user_id, created_at desc);

create table if not exists public.retailer_order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.retailer_orders (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null,
  note text,
  recorded_at timestamptz not null default now()
);

create index if not exists retailer_order_status_history_order_idx
  on public.retailer_order_status_history (order_id, recorded_at desc);

create table if not exists public.retailer_integration_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  retailer text not null,
  event_type text not null,
  error_code text,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists retailer_integration_events_user_idx
  on public.retailer_integration_events (user_id, created_at desc);

-- Enable RLS on all tables
alter table public.retailer_connections enable row level security;
alter table public.retailer_oauth_states enable row level security;
alter table public.retailer_product_searches enable row level security;
alter table public.retailer_product_mappings enable row level security;
alter table public.retailer_carts enable row level security;
alter table public.retailer_orders enable row level security;
alter table public.retailer_order_status_history enable row level security;
alter table public.retailer_integration_events enable row level security;

-- Revoke broad default privileges
revoke all on public.retailer_connections from anon, authenticated;
revoke all on public.retailer_oauth_states from anon, authenticated;
revoke all on public.retailer_product_searches from anon, authenticated;
revoke all on public.retailer_product_mappings from anon, authenticated;
revoke all on public.retailer_carts from anon, authenticated;
revoke all on public.retailer_orders from anon, authenticated;
revoke all on public.retailer_order_status_history from anon, authenticated;
revoke all on public.retailer_integration_events from anon, authenticated;

-- Grant minimal operations to authenticated users only
grant select, insert, update, delete on public.retailer_connections to authenticated;
grant select, insert, delete on public.retailer_oauth_states to authenticated;
grant select, insert on public.retailer_product_searches to authenticated;
grant select, insert, update on public.retailer_product_mappings to authenticated;
grant select, insert, update, delete on public.retailer_carts to authenticated;
grant select, insert, update on public.retailer_orders to authenticated;
grant select, insert on public.retailer_order_status_history to authenticated;
grant select, insert on public.retailer_integration_events to authenticated;

-- Per-user RLS policies
create policy "Manage own retailer connections" on public.retailer_connections
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Manage own oauth states" on public.retailer_oauth_states
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Read and log own searches" on public.retailer_product_searches
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Read product mappings" on public.retailer_product_mappings
  for select to authenticated
  using (true);

create policy "Upsert product mappings when authenticated" on public.retailer_product_mappings
  for insert to authenticated
  with check (true);

create policy "Update product mappings when authenticated" on public.retailer_product_mappings
  for update to authenticated
  using (true)
  with check (true);

create policy "Manage own retailer carts" on public.retailer_carts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Manage own retailer orders" on public.retailer_orders
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Manage own order status history" on public.retailer_order_status_history
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Manage own integration events" on public.retailer_integration_events
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
