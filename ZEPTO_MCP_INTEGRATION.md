# Zepto MCP Integration Guide for PaisaBasket

This document covers the architecture, setup, Zepto allowlisting requirements, testing, deployment, limitations, and rollback steps for integrating **Zepto MCP** (`https://mcp.zepto.co.in/mcp`) into PaisaBasket.

---

## 1. Modified and Newly Created Files

### Created Files
- **Retailer Integration Layer (`lib/retailers/`):**
  - `lib/retailers/types.ts` — Reusable retailer adapter, normalized product, cart, order, and comparison interfaces.
  - `lib/retailers/normalize.ts` — Pack-size parser, unit-price calculator, brand/variant matcher, and `compareRetailerProduct()`.
  - `lib/retailers/registry.ts` — Extensible adapter registry (`ZeptoMcpAdapter` registered; future adapters like Swiggy Instamart plug in here).
- **Zepto MCP Adapter (`lib/retailers/zepto/`):**
  - `lib/retailers/zepto/errors.ts` — Structured integration error codes (`AUTH_REQUIRED`, `AUTH_EXPIRED`, `REDIRECT_URI_NOT_ALLOWLISTED`, `PRICE_CHANGED`, `DUPLICATE_ORDER`, `UNSUPPORTED_TOOL`, `RATE_LIMITED`, `TIMEOUT`, etc.).
  - `lib/retailers/zepto/crypto.ts` — Server-side AES-256-GCM token encryption at rest + S256 PKCE & CSRF state helpers.
  - `lib/retailers/zepto/oauth.ts` — Live OAuth metadata discovery (`/.well-known/oauth-protected-resource` + `https://auth.zepto.co.in/.well-known/oauth-authorization-server`), PKCE authorization URL builder, RFC 7591 client registration helper, token exchange, refresh, and revocation.
  - `lib/retailers/zepto/mcp-client.ts` — MCP Streamable HTTP JSON-RPC 2.0 + SSE client with `initialize`, `tools/list`, `tools/call`, session tracking, and automatic `401` token refresh retry.
  - `lib/retailers/zepto/adapter.ts` — `ZeptoMcpAdapter` implementing runtime `tools/list` schema discovery, search, product details, cart CRUD, price-change verification, and explicitly confirmed order placement.
  - `lib/retailers/zepto/store.ts` — User-isolated Supabase persistence for encrypted tokens, OAuth state, searches, mappings, cart snapshots, orders, and sanitized audit events.
  - `lib/retailers/zepto/zepto.test.ts` — Automated Vitest suite covering crypto, PKCE, normalization, comparison, mocked MCP flows, price-change rejection, and auth/tool error handling.
- **Database Migration:**
  - `supabase/migrations/20261213000000_zepto_mcp_integration.sql`
- **Backend API Routes (`app/api/retailers/zepto/`):**
  - `app/api/retailers/zepto/_helpers.ts`
  - `app/api/retailers/zepto/status/route.ts`
  - `app/api/retailers/zepto/connect/route.ts`
  - `app/api/retailers/zepto/callback/route.ts`
  - `app/api/retailers/zepto/disconnect/route.ts`
  - `app/api/retailers/zepto/search/route.ts`
  - `app/api/retailers/zepto/product/[id]/route.ts`
  - `app/api/retailers/zepto/cart/route.ts`
  - `app/api/retailers/zepto/orders/route.ts`
  - `app/api/retailers/zepto/routes.test.ts`
- **Frontend (`app/zepto/`):**
  - `app/zepto/page.tsx` — Server-authenticated entry page (`/zepto`).
  - `app/zepto/view.tsx` — Zepto connection card, live product search, cross-retailer comparison panel, dedicated Zepto cart, explicit order confirmation modal, and order history.

### Modified Files
- `.env.example` — Added Zepto MCP server-only environment variable templates.
- `proxy.ts` — Added `/zepto/:path*` and `/api/retailers/:path*` to Supabase session refresh matcher.
- `app/layout.tsx` — Added `⚡ Zepto Live` link to main navigation.
- `app/compare/view.tsx` — Added `⚡ Check live Zepto MCP prices & cart →` link inside the comparison summary.
- `app/globals.css` — Added `.zepto-*` responsive fintech styling.

---

## 2. Environment Variables Required

Add these **server-side only** variables to `.env.local` (development) and Vercel Production Environment Variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `ZEPTO_TOKEN_ENCRYPTION_KEY` | **Yes** | 64-hex-char (32-byte) secret for AES-256-GCM encryption of stored Zepto access/refresh tokens and PKCE verifiers. Generate via `openssl rand -hex 32`. |
| `ZEPTO_MCP_ENDPOINT` | Optional | Defaults to `https://mcp.zepto.co.in/mcp`. |
| `ZEPTO_OAUTH_REDIRECT_URI` | **Yes (Prod)** | Exact callback URI registered with Zepto (e.g. `https://paisabasket.vercel.app/api/retailers/zepto/callback`). Defaults to `<origin>/api/retailers/zepto/callback`. |
| `ZEPTO_OAUTH_CLIENT_ID` | Optional / Partner | Pre-registered Zepto OAuth client ID (if provided by Zepto instead of RFC 7591 dynamic client registration). |
| `ZEPTO_OAUTH_CLIENT_SECRET` | Optional | Client secret if Zepto issues a confidential OAuth client. |
| `ZEPTO_OAUTH_ALLOWLIST_CONFIRMED` | Optional | Set to `true` once Zepto has whitelisted your callback URL to hide the allowlist warning notice. |

Never prefix any Zepto secret or token key with `NEXT_PUBLIC_`.

---

## 3. Authentication Setup Instructions

1. Zepto MCP authenticates via **OAuth 2.1 + S256 PKCE** against `https://auth.zepto.co.in` (discovered dynamically from `https://mcp.zepto.co.in/.well-known/oauth-protected-resource`).
2. Users first sign in to their PaisaBasket Supabase account (`/login?next=/zepto`).
3. Clicking **Connect Zepto Account** triggers `POST /api/retailers/zepto/connect`, stores a short-lived encrypted PKCE verifier in `retailer_oauth_states`, and redirects the user's browser to `https://auth.zepto.co.in/authorize`.
4. The user enters their Indian mobile number and OTP directly on Zepto's hosted authorization page (PaisaBasket never collects or stores Zepto OTPs or passwords).
5. Zepto redirects back to `/api/retailers/zepto/callback`, which exchanges the authorization code for access/refresh tokens, inspects Zepto's live MCP capabilities via `initialize` + `tools/list`, encrypts the tokens at rest with AES-256-GCM, and redirects to `/zepto`.

---

## 4. Zepto OAuth Redirect URI Requirements

Per the official `zeptonow/mcp` repository (`README.md`), Zepto's default allowlisted redirect URIs are:
- `http://localhost`
- `http://localhost/callback`
- `http://127.0.0.1`
- `http://127.0.0.1/callback`
- `https://claude.ai/api/mcp/auth_callback`
- `https://insiders.vscode.dev/redirect`
- `https://oauth.pstmn.io/v1/callback`
- `https://vscode.dev/redirect`
- `claude://claude.ai/settings/connectors`

**Action Required for PaisaBasket:**
- Request Zepto (`github.com/zeptonow/mcp` issues or Zepto partner team) to whitelist:
  - Local dev callback: `http://localhost:3000/api/retailers/zepto/callback`
  - Production callback: `https://paisabasket.vercel.app/api/retailers/zepto/callback`
- Until whitelisted, `https://auth.zepto.co.in/register` or `/authorize` may reject custom web callback URLs with a redirect URI error.

---

## 5. Zepto Partnership / Commercial Approval Requirements

- **Not a Sandbox:** Per `zeptonow/mcp`, `https://mcp.zepto.co.in/mcp` connects to **real Zepto consumer accounts** and places **real orders**.
- **Commercial / Terms Review:** Connecting a third-party multi-retailer comparison web app (`paisabasket.vercel.app`) for consumer-facing automated browsing/ordering requires:
  1. Zepto OAuth redirect URI allowlisting (and a dedicated `client_id` if dynamic registration is restricted to first-party AI clients).
  2. Written confirmation/commercial approval from Zepto regarding third-party web aggregation, cart/checkout initiation, and rate-limit quotas.

---

## 6. Database Migration Instructions

Apply the new migration to your Supabase project **after** the existing 6 migrations:
```bash
supabase db push
```
Or run `supabase/migrations/20261213000000_zepto_mcp_integration.sql` in the **Supabase SQL Editor**.
Verify that Row-Level Security (RLS) is enabled on all 8 `retailer_*` tables and `public` schema remains exposed in Supabase Data API settings.

---

## 7. Local Testing Instructions

1. Ensure `.env.local` includes `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `ZEPTO_TOKEN_ENCRYPTION_KEY` (64 hex chars).
2. Run automated unit & API security tests (uses mocked MCP/OAuth responses; never places real orders):
   ```bash
   npm test
   ```
3. Verify TypeScript, lint, and Next.js build:
   ```bash
   npx tsc --noEmit && npm run lint && npm run build
   ```
4. Start local server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000/zepto` (requires signing in via `/login`).

---

## 8. Production Deployment Instructions

1. Apply `supabase/migrations/20261213000000_zepto_mcp_integration.sql` to production Supabase.
2. Add `ZEPTO_TOKEN_ENCRYPTION_KEY`, `ZEPTO_OAUTH_REDIRECT_URI=https://paisabasket.vercel.app/api/retailers/zepto/callback`, and (once issued by Zepto) `ZEPTO_OAUTH_CLIENT_ID` / `ZEPTO_OAUTH_CLIENT_SECRET` / `ZEPTO_OAUTH_ALLOWLIST_CONFIRMED=true` to Vercel Production environment variables.
3. Deploy via `npx vercel deploy --prod`.
4. Verify `/zepto` sign-in, OAuth redirect, live search, cart sync, and price-change handling using a controlled test Zepto account before enabling broadly.

---

## 9. Known Limitations

- **Runtime Tool Schema Discovery:** `zeptonow/mcp` does not publish static JSON tool schemas publicly without an authenticated session. `ZeptoMcpAdapter` discovers tools dynamically via `tools/list` after OAuth; if Zepto renames or omits a tool (e.g. `lookup_product` or `place_order`), the UI cleanly surfaces `UNSUPPORTED_TOOL` rather than fabricating data.
- **Redirect URI Allowlist:** Production and `localhost:3000` callbacks require Zepto allowlisting.
- **Cart Synchronization:** The Zepto MCP cart belongs to the user's authenticated Zepto MCP session and is explicitly kept separate from PaisaBasket's local multi-store comparison basket; native app cart sync should be verified with a live authenticated account during acceptance testing.
- **External Payment Handoff:** For UPI/Card/UPI Reserve Pay orders where Zepto requires an external payment step, PaisaBasket displays the official `paymentActionUrl` returned by Zepto and never collects or stores card numbers or UPI PINs.

---

## 10. Rollback Instructions

1. **Immediate Feature Disable:** Remove or hide the `/zepto` nav link in `app/layout.tsx` and unset `ZEPTO_TOKEN_ENCRYPTION_KEY` in Vercel (which blocks new Zepto OAuth connects safely with HTTP 503).
2. **Database Rollback (if needed):** Drop the new `retailer_*` tables (`retailer_integration_events`, `retailer_order_status_history`, `retailer_orders`, `retailer_carts`, `retailer_product_mappings`, `retailer_product_searches`, `retailer_oauth_states`, `retailer_connections`) without touching `baskets`, `basket_items`, `pilot_shops`, `pilot_offers`, or `customer_payments`.
