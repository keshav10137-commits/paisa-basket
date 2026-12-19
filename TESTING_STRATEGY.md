# Paisa Basket — Testing Strategy & Quality Gates

## 1. Test Pyramid
1. **Unit & Security Controls (`vitest run`)**
   - Deterministic pricing, pack rounding, savings, barcode, and location helpers.
   - OWASP controls (`lib/security/owasp.test.ts`): UUID/SQLi rejection, CSRF origin checks, XSS HTML escaping.
   - Telemetry & PII scrubbing (`lib/analytics/analytics.test.ts`, `lib/monitoring/sentry.test.ts`).
2. **API Integration & Authorization (`vitest run`)**
   - Mocked Supabase Auth + RLS ownership boundaries (`401` unauthenticated, `403` forbidden, `404` cross-user IDOR).
   - Checkout atomicity, minimum order (`422`), idempotency (`409`), rate limiting (`429`).
   - Payment auth, ownership, amount bounds (`400`), and order status least-privilege (`403` customer `PATCH`, `200` admin/HMAC).
   - Retailer integration (`lib/retailers/zepto/*` with mocked OAuth/MCP).
   - n8n HMAC-SHA256 webhooks, replay window (`300s`), duplicate `event_id` detection, and Resend retry handling.
3. **End-to-End Journeys (`playwright test`)**
   - Configured in [playwright.config.ts](file:///Users/keshavg/Desktop/paise%20basket/playwright.config.ts) and [tests/e2e/critical-journeys.spec.ts](file:///Users/keshavg/Desktop/paise%20basket/tests/e2e/critical-journeys.spec.ts).
   - Covers homepage → comparison, HTTP security headers, unauthenticated redirect to `/login` for `/cart`, `/checkout`, `/orders`, `/zepto`, and unauthenticated API `401` rejections.
4. **CI/CD Security & Quality Gates ([ci-security.yml](file:///Users/keshavg/Desktop/paise%20basket/.github/workflows/ci-security.yml))**
   - ESLint (`npm run lint`)
   - TypeScript (`npx tsc --noEmit`)
   - Vitest (`npm test`)
   - Production dependency audit (`npm audit --omit=dev --audit-level=high`)
   - Secret scanning (`gitleaks/gitleaks-action@v2`)
   - Production build (`npm run build`)
   - Playwright E2E (`npm run test:e2e`)
   - OWASP ZAP Baseline Scan (`zaproxy/action-baseline@v0.14.0`, `fail_action: true`)
