-- User-owned saved baskets. Product IDs are validated against the app catalogue.

create table if not exists public.baskets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  payment_method text not null default 'upi' check (payment_method in ('upi', 'card', 'cash')),
  upi_offer_eligible boolean not null default true,
  budget_paise integer check (budget_paise >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists baskets_user_created_idx
  on public.baskets (user_id, created_at desc);

create table if not exists public.basket_items (
  basket_id uuid not null references public.baskets (id) on delete cascade,
  product_id text not null,
  required_quantity integer not null check (required_quantity > 0),
  primary key (basket_id, product_id)
);

alter table public.baskets enable row level security;
alter table public.basket_items enable row level security;

revoke all on public.baskets from anon, authenticated;
revoke all on public.basket_items from anon, authenticated;
grant select, insert, delete on public.baskets to authenticated;
grant select, insert on public.basket_items to authenticated;

create policy "Read own baskets" on public.baskets
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own baskets" on public.baskets
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Delete own baskets" on public.baskets
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "Read items of own baskets" on public.basket_items
  for select to authenticated using (
    exists (select 1 from public.baskets b
      where b.id = basket_id and b.user_id = (select auth.uid()))
  );
create policy "Add items to own baskets" on public.basket_items
  for insert to authenticated with check (
    exists (select 1 from public.baskets b
      where b.id = basket_id and b.user_id = (select auth.uid()))
  );
