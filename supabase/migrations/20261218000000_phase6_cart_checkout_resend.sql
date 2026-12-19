-- Phase 6: Grocery Cart, Checkout, Order Management & Transactional Email Outbox (Resend)
-- Enforces per-user RLS isolation, atomic Postgres transactions via SECURITY INVOKER RPCs,
-- single-retailer cart constraints, and idempotent order & email delivery tracking.

create table if not exists public.grocery_carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  retailer_id text not null check (char_length(retailer_id) between 1 and 80),
  retailer_name text not null check (char_length(retailer_name) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.grocery_cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.grocery_carts (id) on delete cascade,
  product_id text not null check (char_length(product_id) between 1 and 160),
  offer_id text not null check (char_length(offer_id) between 1 and 160),
  product_name text not null check (char_length(product_name) between 1 and 200),
  unit text not null check (unit in ('g', 'ml', 'pcs')),
  package_quantity integer not null check (package_quantity > 0),
  quantity integer not null check (quantity between 1 and 50),
  saved_unit_price_paise integer not null check (saved_unit_price_paise >= 0),
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cart_id, offer_id)
);

create index if not exists grocery_cart_items_cart_idx
  on public.grocery_cart_items (cart_id);

create table if not exists public.grocery_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  retailer_id text not null check (char_length(retailer_id) between 1 and 80),
  retailer_name text not null check (char_length(retailer_name) between 1 and 120),
  status text not null check (status in ('pending_confirmation', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled')),
  payment_method text not null check (payment_method in ('upi', 'card', 'cash')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'confirmed', 'failed', 'not_required')),
  payment_reference text,
  subtotal_paise integer not null check (subtotal_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  delivery_fee_paise integer not null default 0 check (delivery_fee_paise >= 0),
  total_paise integer not null check (total_paise >= 0),
  applied_discount_id text,
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  customer_email text not null check (char_length(customer_email) between 3 and 200),
  customer_phone text not null check (char_length(customer_phone) between 10 and 20),
  delivery_address jsonb not null,
  notes text,
  confirmed_by_user_at timestamptz not null,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index if not exists grocery_orders_user_created_idx
  on public.grocery_orders (user_id, created_at desc);

create table if not exists public.grocery_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.grocery_orders (id) on delete cascade,
  product_id text not null,
  offer_id text not null,
  product_name text not null,
  unit text not null check (unit in ('g', 'ml', 'pcs')),
  package_quantity integer not null check (package_quantity > 0),
  quantity integer not null check (quantity > 0),
  unit_price_paise integer not null check (unit_price_paise >= 0),
  line_total_paise integer not null check (line_total_paise >= 0),
  image_url text
);

create index if not exists grocery_order_items_order_idx
  on public.grocery_order_items (order_id);

create table if not exists public.grocery_order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.grocery_orders (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null,
  note text,
  recorded_at timestamptz not null default now()
);

create index if not exists grocery_order_status_history_order_idx
  on public.grocery_order_status_history (order_id, recorded_at desc);

create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  order_id uuid not null references public.grocery_orders (id) on delete cascade,
  email_type text not null check (email_type in ('order_confirmation', 'order_status_update', 'order_cancellation', 'payment_confirmation')),
  idempotency_key text not null unique,
  recipient_email text not null,
  subject text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts > 0),
  provider_message_id text,
  last_error text,
  next_retry_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists email_outbox_order_idx
  on public.email_outbox (order_id, created_at desc);

create index if not exists email_outbox_retry_idx
  on public.email_outbox (status, next_retry_at)
  where status in ('pending', 'failed');

-- Enable RLS on all Phase 6 tables
alter table public.grocery_carts enable row level security;
alter table public.grocery_cart_items enable row level security;
alter table public.grocery_orders enable row level security;
alter table public.grocery_order_items enable row level security;
alter table public.grocery_order_status_history enable row level security;
alter table public.email_outbox enable row level security;

-- Revoke broad default privileges
revoke all on public.grocery_carts from anon, authenticated;
revoke all on public.grocery_cart_items from anon, authenticated;
revoke all on public.grocery_orders from anon, authenticated;
revoke all on public.grocery_order_items from anon, authenticated;
revoke all on public.grocery_order_status_history from anon, authenticated;
revoke all on public.email_outbox from anon, authenticated;

-- Minimal grants to authenticated users only
grant select, insert, update, delete on public.grocery_carts to authenticated;
grant select, insert, update, delete on public.grocery_cart_items to authenticated;
grant select, insert, update on public.grocery_orders to authenticated;
grant select, insert on public.grocery_order_items to authenticated;
grant select, insert on public.grocery_order_status_history to authenticated;
grant select, insert, update on public.email_outbox to authenticated;

-- Per-user RLS policies
create policy "Manage own grocery cart" on public.grocery_carts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Manage own grocery cart items" on public.grocery_cart_items
  for all to authenticated
  using (
    exists (
      select 1 from public.grocery_carts c
      where c.id = cart_id and c.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.grocery_carts c
      where c.id = cart_id and c.user_id = (select auth.uid())
    )
  );

create policy "Manage own grocery orders" on public.grocery_orders
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Manage own grocery order items" on public.grocery_order_items
  for all to authenticated
  using (
    exists (
      select 1 from public.grocery_orders o
      where o.id = order_id and o.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.grocery_orders o
      where o.id = order_id and o.user_id = (select auth.uid())
    )
  );

create policy "Manage own grocery order status history" on public.grocery_order_status_history
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Manage own email outbox" on public.email_outbox
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Atomic Postgres transaction for order placement + order items + status history + email outbox + cart clear
create or replace function public.place_grocery_order_tx(
  p_order_number text,
  p_idempotency_key text,
  p_retailer_id text,
  p_retailer_name text,
  p_payment_method text,
  p_payment_status text,
  p_payment_reference text,
  p_subtotal_paise integer,
  p_discount_paise integer,
  p_delivery_fee_paise integer,
  p_total_paise integer,
  p_applied_discount_id text,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_delivery_address jsonb,
  p_notes text,
  p_items jsonb,
  p_email_subject text,
  p_email_payload jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order_id uuid;
  v_outbox_id uuid;
  v_status text := case when p_payment_method = 'cash' then 'confirmed' else 'pending_confirmation' end;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item' using errcode = '22023';
  end if;

  insert into public.grocery_orders (
    order_number, user_id, idempotency_key, retailer_id, retailer_name,
    status, payment_method, payment_status, payment_reference,
    subtotal_paise, discount_paise, delivery_fee_paise, total_paise,
    applied_discount_id, customer_name, customer_email, customer_phone,
    delivery_address, notes, confirmed_by_user_at, created_at, updated_at
  )
  values (
    p_order_number, v_uid, p_idempotency_key, p_retailer_id, p_retailer_name,
    v_status, p_payment_method, p_payment_status, p_payment_reference,
    p_subtotal_paise, p_discount_paise, p_delivery_fee_paise, p_total_paise,
    p_applied_discount_id, p_customer_name, p_customer_email, p_customer_phone,
    p_delivery_address, p_notes, v_now, v_now, v_now
  )
  returning id into v_order_id;

  insert into public.grocery_order_items (
    order_id, product_id, offer_id, product_name, unit,
    package_quantity, quantity, unit_price_paise, line_total_paise, image_url
  )
  select
    v_order_id,
    item->>'productId',
    item->>'offerId',
    item->>'productName',
    item->>'unit',
    (item->>'packageQuantity')::integer,
    (item->>'quantity')::integer,
    (item->>'unitPricePaise')::integer,
    (item->>'lineTotalPaise')::integer,
    item->>'imageUrl'
  from jsonb_array_elements(p_items) as item;

  insert into public.grocery_order_status_history (
    order_id, user_id, status, note, recorded_at
  )
  values (
    v_order_id,
    v_uid,
    v_status,
    case
      when p_payment_method = 'cash' then 'Order confirmed by customer (Cash on Delivery).'
      else 'Order created and explicitly confirmed by customer.'
    end,
    v_now
  );

  insert into public.email_outbox (
    user_id, order_id, email_type, idempotency_key, recipient_email,
    subject, payload, status, attempts, max_attempts, created_at, updated_at
  )
  values (
    v_uid,
    v_order_id,
    'order_confirmation',
    'order_confirmation:' || v_order_id::text,
    p_customer_email,
    p_email_subject,
    p_email_payload,
    'pending',
    0,
    3,
    v_now,
    v_now
  )
  returning id into v_outbox_id;

  delete from public.grocery_carts where user_id = v_uid;

  return jsonb_build_object(
    'orderId', v_order_id,
    'orderNumber', p_order_number,
    'status', v_status,
    'outboxId', v_outbox_id,
    'createdAt', v_now
  );
end;
$$;

-- Atomic Postgres transaction for order cancellation + outbox enqueue
create or replace function public.cancel_grocery_order_tx(
  p_order_id uuid,
  p_reason text,
  p_email_subject text,
  p_email_payload jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.grocery_orders%rowtype;
  v_outbox_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_order
  from public.grocery_orders
  where id = p_order_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  if v_order.status not in ('pending_confirmation', 'confirmed') then
    raise exception 'Order in status % cannot be cancelled', v_order.status using errcode = '22023';
  end if;

  update public.grocery_orders
  set status = 'cancelled',
      cancelled_at = v_now,
      cancellation_reason = coalesce(nullif(trim(p_reason), ''), 'Cancelled by customer'),
      updated_at = v_now
  where id = p_order_id and user_id = v_uid;

  insert into public.grocery_order_status_history (
    order_id, user_id, status, note, recorded_at
  )
  values (
    p_order_id,
    v_uid,
    'cancelled',
    coalesce(nullif(trim(p_reason), ''), 'Cancelled by customer'),
    v_now
  );

  insert into public.email_outbox (
    user_id, order_id, email_type, idempotency_key, recipient_email,
    subject, payload, status, attempts, max_attempts, created_at, updated_at
  )
  values (
    v_uid,
    p_order_id,
    'order_cancellation',
    'order_cancellation:' || p_order_id::text,
    v_order.customer_email,
    p_email_subject,
    p_email_payload,
    'pending',
    0,
    3,
    v_now,
    v_now
  )
  on conflict (idempotency_key) do nothing
  returning id into v_outbox_id;

  return jsonb_build_object(
    'orderId', p_order_id,
    'status', 'cancelled',
    'outboxId', v_outbox_id,
    'updatedAt', v_now
  );
end;
$$;

-- Atomic Postgres transaction for order status progression + outbox enqueue
create or replace function public.update_grocery_order_status_tx(
  p_order_id uuid,
  p_new_status text,
  p_note text,
  p_email_subject text,
  p_email_payload jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.grocery_orders%rowtype;
  v_outbox_id uuid;
  v_now timestamptz := now();
  v_idem text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_new_status not in ('confirmed', 'preparing', 'out_for_delivery', 'delivered') then
    raise exception 'Unsupported status transition: %', p_new_status using errcode = '22023';
  end if;

  select * into v_order
  from public.grocery_orders
  where id = p_order_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  if v_order.status in ('cancelled', 'delivered') then
    raise exception 'Order in status % cannot be updated', v_order.status using errcode = '22023';
  end if;

  if v_order.status = p_new_status then
    return jsonb_build_object(
      'orderId', p_order_id,
      'status', v_order.status,
      'outboxId', null,
      'updatedAt', v_order.updated_at
    );
  end if;

  update public.grocery_orders
  set status = p_new_status,
      updated_at = v_now
  where id = p_order_id and user_id = v_uid;

  insert into public.grocery_order_status_history (
    order_id, user_id, status, note, recorded_at
  )
  values (
    p_order_id,
    v_uid,
    p_new_status,
    coalesce(nullif(trim(p_note), ''), 'Order status updated to ' || p_new_status),
    v_now
  );

  v_idem := 'order_status_update:' || p_order_id::text || ':' || p_new_status;

  insert into public.email_outbox (
    user_id, order_id, email_type, idempotency_key, recipient_email,
    subject, payload, status, attempts, max_attempts, created_at, updated_at
  )
  values (
    v_uid,
    p_order_id,
    'order_status_update',
    v_idem,
    v_order.customer_email,
    p_email_subject,
    p_email_payload,
    'pending',
    0,
    3,
    v_now,
    v_now
  )
  on conflict (idempotency_key) do nothing
  returning id into v_outbox_id;

  return jsonb_build_object(
    'orderId', p_order_id,
    'status', p_new_status,
    'outboxId', v_outbox_id,
    'updatedAt', v_now
  );
end;
$$;

-- Atomic Postgres transaction for payment confirmation + outbox enqueue
create or replace function public.confirm_grocery_order_payment_tx(
  p_order_id uuid,
  p_payment_reference text,
  p_email_subject text,
  p_email_payload jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.grocery_orders%rowtype;
  v_next_status text;
  v_outbox_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_order
  from public.grocery_orders
  where id = p_order_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Cannot confirm payment for a cancelled order' using errcode = '22023';
  end if;

  v_next_status := case when v_order.status = 'pending_confirmation' then 'confirmed' else v_order.status end;

  update public.grocery_orders
  set payment_status = 'confirmed',
      payment_reference = coalesce(nullif(trim(p_payment_reference), ''), payment_reference),
      status = v_next_status,
      updated_at = v_now
  where id = p_order_id and user_id = v_uid;

  insert into public.grocery_order_status_history (
    order_id, user_id, status, note, recorded_at
  )
  values (
    p_order_id,
    v_uid,
    v_next_status,
    'Payment confirmed (' || v_order.payment_method || ').',
    v_now
  );

  insert into public.email_outbox (
    user_id, order_id, email_type, idempotency_key, recipient_email,
    subject, payload, status, attempts, max_attempts, created_at, updated_at
  )
  values (
    v_uid,
    p_order_id,
    'payment_confirmation',
    'payment_confirmation:' || p_order_id::text,
    v_order.customer_email,
    p_email_subject,
    p_email_payload,
    'pending',
    0,
    3,
    v_now,
    v_now
  )
  on conflict (idempotency_key) do nothing
  returning id into v_outbox_id;

  return jsonb_build_object(
    'orderId', p_order_id,
    'status', v_next_status,
    'paymentStatus', 'confirmed',
    'outboxId', v_outbox_id,
    'updatedAt', v_now
  );
end;
$$;

grant execute on function public.place_grocery_order_tx(
  text, text, text, text, text, text, text, integer, integer, integer, integer,
  text, text, text, text, jsonb, text, jsonb, text, jsonb
) to authenticated;

grant execute on function public.cancel_grocery_order_tx(uuid, text, text, jsonb) to authenticated;
grant execute on function public.update_grocery_order_status_tx(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.confirm_grocery_order_payment_tx(uuid, text, text, jsonb) to authenticated;
