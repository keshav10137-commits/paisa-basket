# One-shop merchant price pilot

The pilot shop is `pilot-local` (Pilot Local Shop). Rice 1 kg, oil 1 L, and milk 1 L are seeded at **demo prices**, not verified live. Other comparison shops remain demo-only. No merchant relationship is implied until an administrator assigns a participating shop account.

## Database setup

Apply the two merchant migrations in `supabase/migrations/` to your Supabase project in timestamp order. They add `pilot_shops`, `pilot_offers`, `merchant_store_memberships`, and append-only `price_observations`. The merchant update trigger writes `source = 'merchant'` and `observed_at` in the database. The merchant can edit only `price_paise` and `in_stock` for offers at an assigned shop. There is no client-writable verified flag.

Keep `public` exposed in **Integrations → Data API → Settings**; the migrations explicitly grant only the required operations. RLS is enabled on all four tables. The app uses only the public Supabase URL and publishable key from `.env.example`; do not add a service-role or secret key.

## Assign the first merchant safely

1. Have the shop representative create and confirm their own account through `/login`. Verify their identity and the shop relationship outside the app.
2. As a Supabase project administrator, use **SQL Editor** to look up that exact account and assign only `pilot-local`:

   ```sql
   insert into public.merchant_store_memberships (user_id, shop_id)
   select id, 'pilot-local'
   from auth.users
   where email = 'merchant@example.com'
     and email_confirmed_at is not null
   on conflict do nothing;
   ```

   Replace the example email with the confirmed account email. Confirm that exactly one intended account matched. Never offer this insert through a public endpoint or a merchant-facing form.
3. The merchant signs in and opens `/merchant`. Saving a pack price or stock value appends a price observation and immediately changes new `POST /api/compare` results. A seeded pack remains labelled demo until saved by an assigned merchant.
4. To revoke access, delete that account's row from `merchant_store_memberships` as a project administrator. Existing observations remain as historical merchant entries.

The comparison is an estimate, not checkout or a tax invoice. Merchant-entered prices and stock have timestamps but are not independently verified. The pilot migrations were applied and tested locally; apply them to a hosted project separately when one is connected.
