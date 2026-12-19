-- Existing payment claims remain visible to their assigned merchant, but the
-- public API cannot create or mutate payment records while checkout is paused.
drop policy if exists customer_payments_insert_policy on public.customer_payments;
drop policy if exists customer_payments_server_all on public.customer_payments;
drop policy if exists customer_payments_merchant_select_policy on public.customer_payments;
revoke all on public.customer_payments from anon, authenticated;
grant select on public.customer_payments to authenticated;
grant update (status, verified_at, verified_by) on public.customer_payments to authenticated;
create policy customer_payments_merchant_select_policy on public.customer_payments
 for select to authenticated using (
  exists (select 1 from public.merchant_store_memberships m
    where m.user_id = (select auth.uid()) and m.shop_id = customer_payments.shop_id)
 );
drop policy if exists customer_payments_merchant_update_policy on public.customer_payments;
create policy customer_payments_merchant_update_policy on public.customer_payments
 for update to authenticated using (
  exists (select 1 from public.merchant_store_memberships m
          where m.user_id = (select auth.uid()) and m.shop_id = customer_payments.shop_id)
 ) with check (
  exists (select 1 from public.merchant_store_memberships m
          where m.user_id = (select auth.uid()) and m.shop_id = customer_payments.shop_id)
 );
