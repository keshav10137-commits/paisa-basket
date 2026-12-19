# PaisaBasket — PostHog Product Analytics Guide

This guide documents the PostHog integration added to PaisaBasket (`posthog-js`, Supabase Auth identity sync, server-confirmed checkout/order events, privacy controls, funnels, and dashboard recommendations).

## Environment Variables

Configure these public ingestion variables (never use a `phx_` personal API key in browser code):

```env
NEXT_PUBLIC_POSTHOG_KEY=phc_your_project_api_key_here
NEXT_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
# Optional: set to "true" only when testing analytics locally in development
NEXT_PUBLIC_POSTHOG_ENABLE_DEV=false
# Optional: Session Replay is disabled by default; set to "true" to allow on non-sensitive routes after consent
NEXT_PUBLIC_POSTHOG_ENABLE_REPLAY=false
```

## Recommended PostHog Funnels

1. **Grocery Conversion Funnel** (Window: 7 days)
   - `$pageview` (`page_name = "/"`) → `product_searched` → `comparison_viewed` → `add_to_cart` → `checkout_started` → `order_created`
2. **Cart Abandonment Funnel** (Window: 24 hours)
   - `add_to_cart` → `checkout_started` → `checkout_abandoned` (or inverse drop-off to `checkout_completed`)
3. **User Acquisition Funnel** (Window: 7 days)
   - `$pageview` (`page_name = "/"`) → `signup_started` → Supabase `identify` / `signup_completed` → `product_searched`
4. **Retention Funnel** (Window: 30 days)
   - `signup_completed` (or first identified event) → first `order_created` → repeat `order_created`

## Recommended PostHog Dashboard Widgets

- **Active Users (DAU / MAU)**: Trend of unique users on `$pageview` / `comparison_viewed`
- **Product Search Activity**: Trend & count of `product_searched`
- **Top Product Categories**: Breakdown of `product_viewed` / `product_searched` by `product_category`
- **Top Selected Retailers**: Breakdown of `retailer_selected` by `retailer_id`
- **Add-to-Cart & Checkout Conversion**: Conversion ratios from `comparison_viewed` → `add_to_cart` → `checkout_started` → `order_created`
- **Cart Abandonment Rate**: Ratio of `checkout_abandoned` to `checkout_started`
- **Successful Orders**: Count of server-confirmed `order_created` (deduplicated via `$insert_id`)
- **Cancellations**: Count of server-confirmed `order_cancelled`
- **Device Breakdown**: Breakdown of `$pageview` and `order_created` by `device_category`
- **Feature Adoption**: Breakdown by `feature_name` (`catalog_search`, `basket_comparison`, `grocery_cart`, `grocery_checkout`, `order_management`)

## Privacy & Session Replay Policy

- Opt-out by default (`opt_out_capturing_by_default: true`) until explicit user consent (`Accept`) is granted in the consent banner or footer control.
- `autocapture: false`, `ip: false`, `respect_dnt: true`, `person_profiles: "identified_only"`.
- Session Replay is disabled by default (`NEXT_PUBLIC_POSTHOG_ENABLE_REPLAY=false`) and always stopped on sensitive routes: `/login`, `/login/reset-password`, `/auth`, `/checkout`, `/orders`, `/merchant/payments`, and `/zepto`.
- All inputs are masked (`maskAllInputs: true`) and forbidden property keys/patterns (email, phone, password, OTP, tokens, addresses, pincodes, payment references) are stripped before send.

## Vercel Deployment Prerequisites

1. In Vercel Project Settings → **Environment Variables**, add:
   - `NEXT_PUBLIC_POSTHOG_KEY` (your `phc_...` ingestion key)
   - `NEXT_PUBLIC_POSTHOG_HOST` (`https://us.i.posthog.com` or `https://eu.i.posthog.com`)
2. Deploy only after explicit approval (`vercel --prod`).
