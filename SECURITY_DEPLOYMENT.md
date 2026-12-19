# PaisaBasket Secure Deployment Guide

## 1. HTTPS Enforcement
- **Vercel Edge TLS**: All production and preview domains on Vercel terminate TLS 1.2/1.3 automatically.
- **HSTS & CSP**: `next.config.ts` sets `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` and `upgrade-insecure-requests` in `Content-Security-Policy`.
- **Proxy HTTP-to-HTTPS Upgrade**: `lib/supabase/proxy.ts` uses `shouldEnforceHttpsRedirect()` to redirect any non-localhost `x-forwarded-proto: http` request in production with HTTP `308` and logs an `insecure_http_redirect` anomaly.

## 2. Secret Management
- **Local Development**: Secrets live in `.env.local`, which is excluded from Git by `.gitignore` (`.env*` with `!.env.example`).
- **Production (Vercel)**: Store all server-only secrets (`DATABASE_URL`, `DIRECT_URL`, `RESEND_API_KEY`, `GROQ_API_KEY`, `ZEPTO_OAUTH_CLIENT_SECRET`, `ZEPTO_TOKEN_ENCRYPTION_KEY`, `N8N_WEBHOOK_SECRET`, `UPSTASH_REDIS_REST_TOKEN`, `SENTRY_AUTH_TOKEN`) as encrypted Vercel Environment Variables scoped to Production/Preview. Never prefix server secrets with `NEXT_PUBLIC_`.
- **Runtime Hygiene**: `auditPublicEnvExposure()` in `lib/security/deployment.ts` checks for accidental `NEXT_PUBLIC_` secret exposure, and `lib/monitoring/sentry.ts` scrubs API keys, bearer tokens, emails, cookies, and auth headers from logs, breadcrumbs, and error events.

## 3. Restricting Direct Database Access from the Public Internet
- **TLS Required**: `DATABASE_URL` and `DIRECT_URL` must include `sslmode=require` (or `verify-full`). `lib/prisma.ts` validates this via `validateDatabaseTlsUrl()` and refuses `sslmode=disable` or unencrypted remote production URLs.
- **Supabase Network Restrictions**:
  1. In **Supabase Dashboard → Project Settings → Database → Network Restrictions**, restrict direct Postgres access (`5432`) to trusted CI/deployment IP allowlists (or disable public direct access when not running migrations).
  2. Connect the serverless Next.js runtime exclusively through the **Supavisor transaction pooler** (`:6543?pgbouncer=true&sslmode=require`).
  3. Keep **Row Level Security (RLS)** enabled on every user-owned table (`grocery_carts`, `grocery_cart_items`, `grocery_orders`, `grocery_order_items`, `price_alerts`, `saved_baskets`, `zepto_connections`) and never expose a `service_role` key to the browser.

## 4. Security & Anomaly Logging
`lib/security/security-logger.ts` emits structured JSON logs (and forwards `warn`/`error` events to Sentry in non-test environments) with SHA-256-hashed IP/account identifiers and automatic secret redaction:
- **Authentication attempts** (`auth.<action>.<outcome>`): sign-in, sign-up, demo sign-in, password reset, and OAuth callback successes, failures, rate limits, and origin blocks.
- **API errors** (`api.error`): route, method, status, error code, and redacted message.
- **Unusual traffic patterns** (`traffic.<kind>`): `bot_detected`, `rate_limited`, `insecure_http_redirect`, `invalid_webhook_signature`, and `csrf_origin_mismatch`.
