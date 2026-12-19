-- No sessions or prices are seeded. Existing merchant assignments remain authoritative.
create table public.shopping_sessions (
 id uuid primary key default gen_random_uuid(),
 shop_id text not null references public.pilot_shops(id),
 title text not null check (length(trim(title)) between 1 and 100),
 active boolean not null default true,
 featured_offer_ids text[] not null default '{}',
 created_at timestamptz not null default now()
);
create unique index one_active_session_per_shop on public.shopping_sessions(shop_id) where active;
create index shopping_sessions_shop_idx on public.shopping_sessions(shop_id);
alter table public.shopping_sessions enable row level security;
revoke all on public.shopping_sessions from anon, authenticated;
grant select on public.shopping_sessions to anon, authenticated;
grant insert (shop_id,title,featured_offer_ids), update (title,active,featured_offer_ids) on public.shopping_sessions to authenticated;
create policy session_read on public.shopping_sessions for select to anon, authenticated using (true);
create policy session_insert on public.shopping_sessions for insert to authenticated with check (
 exists(select 1 from public.merchant_store_memberships m where m.shop_id=shopping_sessions.shop_id and m.user_id=(select auth.uid()))
);
create policy session_update on public.shopping_sessions for update to authenticated using (
 exists(select 1 from public.merchant_store_memberships m where m.shop_id=shopping_sessions.shop_id and m.user_id=(select auth.uid()))
) with check (
 exists(select 1 from public.merchant_store_memberships m where m.shop_id=shopping_sessions.shop_id and m.user_id=(select auth.uid()))
);
create function private.validate_session_features() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if cardinality(new.featured_offer_ids)>100 or exists (
 select 1 from unnest(new.featured_offer_ids) f(id) where not exists (
 select 1 from public.pilot_offers o where o.id=f.id and o.shop_id=new.shop_id
 )) then raise exception 'Featured products must belong to the session shop'; end if;
 return new;
end;
$$;
revoke all on function private.validate_session_features() from public, anon, authenticated;
create trigger validate_session_features before insert or update on public.shopping_sessions for each row execute function private.validate_session_features();
