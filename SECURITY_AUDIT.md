# Paisa Basket — Security Audit Report

**Audit Date:** 2026-12-19  
**Scope:** Next.js 16.4.6 App Router APIs, Supabase Auth & RLS migrations, Prisma 6.19.3 schema, Zepto OAuth/MCP integration, n8n HMAC webhooks, Resend email outbox, PostHog & Sentry telemetry, HTTP headers, and npm dependencies.

---

## Executive Summary
The core architecture already enforces strong baseline controls:
- **Supabase Auth & RLS**: All user-owned tables (`baskets`, `basket_items`, `grocery_carts`, `grocery_cart_items`, `grocery_orders`, `grocery_order_items`, `grocery_order_status_history`, `email_outbox`, `product_price_alerts`, `retailer_connections`, `retailer_oauth_states`, `retailer_carts`, `retailer_orders`) enable Row Level Security with `(select auth.uid()) = user_id` and revoke `anon` write access.
- **Zepto OAuth/MCP**: Uses PKCE + one-time `state` (`consumeOAuthState`), AES-256-GCM encrypted token storage, and never collects or stores Zepto OTPs or passwords.
- **n8n Webhooks**: Enforces HMAC-SHA256 (`timingSafeEqual`), 5-minute replay window, idempotency keys, and distributed/in-memory rate limiting.
- **Checkout & Pricing**: Authoritative server-side recalculation, `SECURITY INVOKER` transactional RPCs, and `(user_id, idempotency_key)` uniqueness.

The inspection identified **7 prioritized findings** requiring remediation and **3 testing/CI-CD gaps**.

---

## Prioritized Findings

| ID | Severity | Category | Affected Files | Vulnerability / Gap | Remediation Plan |
|---|---|---|---|---|---|
| **SEC-01** | **High** | Security Headers & Clickjacking / XSS Defense | [next.config.ts](file:///Users/keshavg/Desktop/paise%20basket/next.config.ts) | Missing HTTP security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `Content-Security-Policy`). | Configure global security headers in `next.config.ts` `headers()` for all routes. |
| **SEC-02** | **High** | Broken Access Control / Unauthenticated Payment APIs | [app/api/payment/create-order/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/payment/create-order/route.ts), [app/api/payment/submit/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/payment/submit/route.ts), [app/api/payment/razorpay/order/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/payment/razorpay/order/route.ts) | Endpoints lack `authenticatedClient()` session checks and rate limiting; `razorpay/order` accepts unvalidated `amountPaise` (negative/non-integer/zero values). | Enforce `authenticatedClient()` + `distributedRateLimit()` + strict integer `amountPaise > 0` bounds validation; update `payment-guard.test.ts` with authenticated session tests. |
| **SEC-03** | **High** | Excessive User Privilege / Order State Integrity | [app/api/orders/[id]/status/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/orders/%5Bid%5D/status/route.ts) | Authenticated order owner can call `PATCH /api/orders/[id]/status` directly to transition their own order to `"delivered"` without fulfillment verification, and lacks UUID param validation. | Validate `id` as strict UUID (`400` on invalid UUID), enforce same-origin check + rate limiting, and restrict customer-initiated transitions vs merchant/automation transitions. |
| **SEC-04** | **Medium** | API Abuse / Missing Rate Limiting on AI & Quote Routes | [app/api/chat/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/chat/route.ts), [app/api/explain/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/explain/route.ts), [app/api/compare/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/compare/route.ts), [app/api/live/quote/route.ts](file:///Users/keshavg/Desktop/paise%20basket/app/api/live/quote/route.ts) | Public AI/Groq and comparison endpoints lack per-IP/user rate limiting, exposing Groq API quota and compute to abuse. | Apply `distributedRateLimit()` keyed by client IP/user on AI and quote endpoints, returning `429` with `Retry-After`. |
| **SEC-05** | **Medium** | CSRF & Input Validation Hardening | Mutating API routes (`cart`, `checkout`, `orders`, `baskets`, `price-alerts`, `payment`) | Mutating cookie-authenticated routes lack explicit `Origin` / `Sec-Fetch-Site` CSRF defense-in-depth and strict UUID format validation on `[id]` route params (causing `500` DB errors on invalid UUIDs). | Add `lib/security/http-guards.ts` (`verifySameOrigin`, `isUuid`, `getClientIp`) and apply across mutating routes and `[id]` handlers. |
| **SEC-06** | **Medium** | Dependency Vulnerabilities | [package.json](file:///Users/keshavg/Desktop/paise%20basket/package.json), `package-lock.json` | `npm audit` reports 17 vulnerabilities (9 moderate, 4 high, 4 critical): `cross-spawn` (critical, fixable), `vite` (critical, dev), `tinypool`/`@vitest/mocker` (dev, Vitest 3.x), `deepmerge-ts`/`effect` (dev, Prisma 6.19.3 CLI), `minimatch`/`semver` (ESLint tooling). | Run non-breaking `npm audit fix` for `cross-spawn`/`minimatch`/`semver`/`vite`, and document remaining dev-only/major-pinned advisories (`prisma@6.19.3`, `vitest@3.2.x`) in `OWASP_CHECKLIST.md`. |
| **SEC-07** | **Low** | CORS & Cross-Origin Isolation | API routes | No explicit CORS allowlist policy on `/api/*`; browser defaults apply. | Ensure API responses do not emit wildcard `Access-Control-Allow-Origin: *` and add strict `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Resource-Policy: same-origin`. |
| **QA-01** | **Gap** | End-to-End & Security Testing | `tests/e2e/`, `lib/security/*.test.ts` | Missing Playwright E2E suite and dedicated OWASP security regression tests (IDOR, SQLi/XSS payloads, expired/invalid tokens, CSRF origin mismatch, rate limits). | Install `@playwright/test`, add E2E specs + security test suite (`tests/security/`). |
| **CICD-01** | **Gap** | Automated Security & Quality Gates | `.github/workflows/ci-security.yml` | No CI/CD pipeline enforcing ESLint, TypeScript, Vitest, Playwright, `npm audit`, secret scanning, and OWASP ZAP baseline scan before deployment. | Create `.github/workflows/ci-security.yml` blocking deployment on critical failures. |
