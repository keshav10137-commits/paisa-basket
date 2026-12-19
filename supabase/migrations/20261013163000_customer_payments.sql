-- Migration: Customer payments, UPI QR, Paytm, Cards, and Razorpay transactions
CREATE TABLE IF NOT EXISTS public.customer_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL UNIQUE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  shop_id TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  amount_paise BIGINT NOT NULL,
  payment_method TEXT NOT NULL, -- 'upi_qr', 'razorpay', 'gpay', 'phonepe', 'paytm', 'card', 'netbanking'
  upi_id TEXT NOT NULL DEFAULT '9344830153@ptaxis',
  payer_identifier TEXT, -- Payer UPI / Paytm number / Card last 4 (Admin/Merchant only)
  transaction_ref TEXT, -- UTR / Razorpay payment ID / Paytm Txn ID (Admin/Merchant only)
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'verified', 'failed'
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  customer_name TEXT,
  customer_phone TEXT,
  customer_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ,
  verified_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_customer_payments_order_id ON public.customer_payments(order_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_shop_id ON public.customer_payments(shop_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_status ON public.customer_payments(status);

ALTER TABLE public.customer_payments ENABLE ROW LEVEL SECURITY;

-- Existing payment records are retained. New public payment submissions stay disabled
-- until a provider-backed merchant checkout is implemented.
drop policy if exists customer_payments_insert_policy on public.customer_payments;
drop policy if exists customer_payments_server_all on public.customer_payments;
drop policy if exists customer_payments_merchant_select_policy on public.customer_payments;
drop policy if exists customer_payments_merchant_update_policy on public.customer_payments;
revoke all on public.customer_payments from anon, authenticated;
grant select on public.customer_payments to authenticated;
grant update (status, verified_at, verified_by) on public.customer_payments to authenticated;
create policy customer_payments_merchant_select_policy on public.customer_payments
 for select to authenticated using (
  exists (select 1 from public.merchant_store_memberships m
    where m.user_id = (select auth.uid()) and m.shop_id = customer_payments.shop_id)
 );
create policy customer_payments_merchant_update_policy on public.customer_payments
 for update to authenticated using (
  exists (select 1 from public.merchant_store_memberships m
    where m.user_id = (select auth.uid()) and m.shop_id = customer_payments.shop_id)
 ) with check (
  exists (select 1 from public.merchant_store_memberships m
    where m.user_id = (select auth.uid()) and m.shop_id = customer_payments.shop_id)
 );
