-- One participating shop. Seed prices are examples until an assigned merchant edits them.
create table public.pilot_shops (
  id text primary key,
  name text not null,
  delivery_fee_paise integer not null check (delivery_fee_paise >= 0)
);

create table public.merchant_store_memberships (
  user_id uuid not null references auth.users (id) on delete cascade,
  shop_id text not null references public.pilot_shops (id) on delete cascade,
  primary key (user_id, shop_id)
);
create index merchant_store_memberships_shop_idx on public.merchant_store_memberships (shop_id);

create table public.pilot_offers (
  id text primary key,
  shop_id text not null references public.pilot_shops (id),
  product_id text not null,
  package_quantity integer not null check (package_quantity > 0),
  price_paise integer not null check (price_paise between 1 and 100000000),
  in_stock boolean not null,
  price_source text not null default 'demo_seed' check (price_source in ('demo_seed', 'merchant')),
  observed_at timestamptz not null default now(),
  unique (shop_id, product_id, package_quantity)
);
create index pilot_offers_shop_idx on public.pilot_offers (shop_id);

create table public.price_observations (
  id bigint generated always as identity primary key,
  offer_id text not null references public.pilot_offers (id),
  price_paise integer not null check (price_paise between 1 and 100000000),
  in_stock boolean not null,
  source text not null check (source in ('demo_seed', 'merchant')),
  observed_at timestamptz not null default now(),
  merchant_user_id uuid references auth.users (id),
  check ((source = 'demo_seed' and merchant_user_id is null)
      or (source = 'merchant' and merchant_user_id is not null))
);
create index price_observations_offer_time_idx
  on public.price_observations (offer_id, observed_at desc, id desc);

alter table public.pilot_shops enable row level security;
alter table public.merchant_store_memberships enable row level security;
alter table public.pilot_offers enable row level security;
alter table public.price_observations enable row level security;

revoke all on public.pilot_shops from anon, authenticated;
revoke all on public.merchant_store_memberships from anon, authenticated;
revoke all on public.pilot_offers from anon, authenticated;
revoke all on public.price_observations from anon, authenticated;

grant select on public.pilot_shops to anon, authenticated;
grant select on public.merchant_store_memberships to authenticated;
grant select on public.pilot_offers to anon, authenticated;
grant update (price_paise, in_stock) on public.pilot_offers to authenticated;
grant select (id, offer_id, price_paise, in_stock, source, observed_at)
  on public.price_observations to anon, authenticated;

create policy "Public pilot shops" on public.pilot_shops
  for select to anon, authenticated using (true);
create policy "Read own merchant membership" on public.merchant_store_memberships
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Public pilot offers" on public.pilot_offers
  for select to anon, authenticated using (true);
create policy "Assigned merchants update only their shop offers" on public.pilot_offers
  for update to authenticated
  using (exists (select 1 from public.merchant_store_memberships m
    where m.shop_id = pilot_offers.shop_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.merchant_store_memberships m
    where m.shop_id = pilot_offers.shop_id and m.user_id = (select auth.uid())));
create policy "Public price history" on public.price_observations
  for select to anon, authenticated using (true);

-- Merchants cannot write source, timestamps, history, or memberships. The database
-- stamps every permitted price/stock change and appends its observation atomically.
create schema if not exists private;
revoke all on schema private from public;
create function private.record_pilot_offer_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  merchant_id uuid := auth.uid();
begin
  if merchant_id is null or not exists (
    select 1 from public.merchant_store_memberships m
    where m.user_id = merchant_id and m.shop_id = old.shop_id
  ) then
    raise exception 'Merchant is not assigned to this shop' using errcode = '42501';
  end if;
  new.price_source := 'merchant';
  new.observed_at := clock_timestamp();
  insert into public.price_observations
    (offer_id, price_paise, in_stock, source, observed_at, merchant_user_id)
  values
    (new.id, new.price_paise, new.in_stock, 'merchant', new.observed_at, merchant_id);
  return new;
end;
$$;
revoke all on function private.record_pilot_offer_update() from public, anon, authenticated;
create trigger pilot_offer_observation
  before update of price_paise, in_stock on public.pilot_offers
  for each row
  when (old.price_paise is distinct from new.price_paise or old.in_stock is distinct from new.in_stock)
  execute function private.record_pilot_offer_update();

insert into public.pilot_shops (id, name, delivery_fee_paise)
values ('pilot-local', 'Pilot Local Shop', 0);
insert into public.pilot_offers
  (id, shop_id, product_id, package_quantity, price_paise, in_stock)
values
  ('pilot-rice-1kg', 'pilot-local', 'rice', 1000, 9500, true),
  ('pilot-oil-1l', 'pilot-local', 'oil', 1000, 18000, true),
  ('pilot-milk-1l', 'pilot-local', 'milk', 1000, 9000, true);
insert into public.price_observations
  (offer_id, price_paise, in_stock, source, observed_at)
select id, price_paise, in_stock, 'demo_seed', observed_at from public.pilot_offers;
