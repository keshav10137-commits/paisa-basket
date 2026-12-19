# PaisaBasket — Phase 7 Automation, Analytics & Monitoring Guide

## 1. Architecture Overview
- **Automation Orchestration (`n8n`)**: External n8n workflows trigger backend endpoints over HMAC-SHA256 signed HTTP requests (`X-PaisaBasket-Timestamp`, `X-PaisaBasket-Signature`, `X-PaisaBasket-Idempotency-Key`), while backend order lifecycle transitions (`lib/orders/service.ts`) dispatch signed webhooks (`dispatchToN8n`) to n8n with `AutomationEvent` idempotency.
- **Transactional Emails (`Resend`)**: Price-drop alerts, savings alerts, and order notifications reuse `lib/email/resend.ts` and `lib/email/templates.ts` with `NotificationLog` / `EmailOutbox` deduplication.
- **Product Analytics (`PostHog`)**: Client + server-confirmed tracking (`lib/analytics/*`) integrated with Supabase Auth UUIDs, consent gating, and prepared Travel Basket events.
- **Error Monitoring (`Sentry`)**: `@sentry/nextjs` (`11.28.0`) across browser, Node.js, Edge, `instrumentation.ts`, and `app/global-error.tsx` with `beforeSend`, `beforeBreadcrumb`, and `beforeSendLog` PII scrubbing (`lib/monitoring/sentry.ts`).
- **Upstash Redis Evaluation (`lib/security/redis.ts`)**: Justified for multi-instance Vercel serverless rate limiting and short-lived distributed webhook locks (`SET NX EX`). Implemented via native `fetch` against Upstash REST API when `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` are set, with automatic in-memory fallback when absent.

## 2. Exported n8n Workflows (`n8n/workflows/`)
Import these 5 JSON files into your n8n instance:
1. `01-grocery-price-monitoring.json` — Every 30 min -> signed `POST /api/automation/n8n/price-check`
2. `02-price-drop-alerts.json` — Every 15 min -> signed `POST /api/automation/n8n/price-alerts`
3. `03-order-status-automation.json` — Webhook `/order-status` -> `GET /api/automation/n8n/orders/[id]` -> `POST /api/automation/n8n/callback`
4. `04-resend-email-automation.json` — Webhook `/resend-notification` -> Resend API -> `POST /api/automation/n8n/callback`
5. `05-background-maintenance.json` — Every 6 hours -> signed `POST /api/automation/n8n/maintenance`

Set these environment variables inside n8n:
- `PAISABASKET_BASE_URL` (e.g. `https://paisabasket.vercel.app`)
- `N8N_WEBHOOK_SECRET` (same 32+ byte secret configured in Vercel)
- `RESEND_API_KEY` & `RESEND_FROM_EMAIL` (for workflow 04)

## 3. Sentry Recommended Alert Rules
1. **Checkout / Order Failure Spike**: Alert immediately when any error occurs on `/api/checkout` or `/api/orders/*`.
2. **n8n Webhook & Email Outbox Failures**: Alert when `Sentry.captureMessage` or `captureException` fires with tag `module:n8n_dispatch` or `module:email_outbox`.
3. **Zepto OAuth / Token Errors**: Alert on errors tagged `/api/retailers/zepto/*`.
4. **Slow API Latency**: Alert when p95 transaction duration on `/api/compare` or `/api/checkout` exceeds `2500ms`.

## 4. Deployment Checklist (Vercel & n8n)
1. **Vercel Production/Preview Environment Variables**:
   - Required now: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `NEXT_PUBLIC_SENTRY_DSN`, `DATABASE_URL`, `DIRECT_URL`
   - Phase 7 / Optional: `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`, `SENTRY_AUTH_TOKEN`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
2. **n8n Hosting**: Deploy n8n Cloud or self-hosted Docker/Render/Railway instance over HTTPS, set n8n env vars above, import `n8n/workflows/*.json`, and activate workflows.
