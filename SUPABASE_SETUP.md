# Supabase setup for PaisaBasket

## Project and migration

Create or connect a Supabase project, then apply `supabase/migrations/20261013101304_user_owned_baskets.sql` using the Supabase CLI migration workflow or the dashboard SQL editor. The migration creates `baskets` and `basket_items`, grants authenticated users the required Data API operations, and enables owner-only RLS. The product catalogue and comparison engine remain in the app.

In **Integrations → Data API → Settings**, keep `public` in exposed schemas. The migration grants table privileges explicitly because newly created public tables may not be exposed automatically. RLS remains enabled on both tables.

## Environment

Copy `.env.example` to an ignored `.env.local` and replace both placeholders with the project's **Project URL** and **publishable key** from **Project Settings → API Keys** or the **Connect** dialog:

```text
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
```

Only these public values are used by the app. Never add a secret or service-role key.

## Authentication dashboard settings

In **Authentication → Providers → Email**, enable the Email provider and email/password sign-ins. Enable **Confirm email** for the hosted project. The app uses a PKCE callback at `/auth/callback` and redirects confirmed users to the dashboard or their comparison. Keep the default confirmation template, or ensure a custom template respects `{{ .RedirectTo }}`.

In **Authentication → URL Configuration**:

| Setting | Local development | Production |
| --- | --- | --- |
| Site URL | `http://localhost:3000` | `https://<your-deployed-host>` |
| Additional Redirect URL | `http://localhost:3000/auth/callback**` | `https://<your-deployed-host>/auth/callback**` |

Also add `http://127.0.0.1:3000/auth/callback**` if you open the local site at `127.0.0.1`. The `**` allows the `next=` query value carried by the confirmation callback. Add each deployment preview's callback URL only when you use that preview for sign-up. For production, restrict allowlisted hosts to those you control.

Hosted projects require email confirmation by default. Supabase's trial mail service has a small sending limit; configure **Authentication → SMTP Settings** if you need reliable demonstration emails beyond that limit.

## Verification checklist

1. Sign up with an email and confirm its link; sign in at `/login`.
2. Compare a basket and choose **Save basket**; reopen it from `/dashboard`.
3. Sign out; `/dashboard` should redirect to `/login`, and `GET /api/baskets` should return 401.
4. With two distinct test users, request the first user's basket ID as the second. `GET /api/baskets/<id>` should return 404, and the second user should not see its items in `/dashboard`.

The comparison route `POST /api/compare` remains public and does not depend on Supabase.

For the one-shop merchant price pilot and administrator-only merchant assignment, see `MERCHANT_PILOT_SETUP.md`.
