# Fraud and deal alerts

`/alerts` checks the demo basket. `/compare` checks the customer's calculated winner; `/live/[id]` checks selected merchant packs and the fresh quote. Rules are deterministic and explain evidence. They indicate risks and misleading deals, not a legal finding that any merchant committed fraud.

Checks: demo/unverified source, merchant observation older than 15 minutes, disconnected source, out-of-stock/missing packs, lower shelf price losing after delivery and instant offers, future cashback separate from payable now, surplus packages, and sample discount conditions. Browser alerts require a button and permission, run only while the page is open, and deduplicate within the browser session.

Online payment endpoints return HTTP 503 `PAYMENT_UNAVAILABLE`. The app-wide QR/UPI account has no verified merchant-to-payee binding, and the previous order endpoint trusted a client-supplied amount. The payment screen is removed from comparison results. Before re-enabling payment, integrate a provider checkout, verify merchant payee ownership, calculate the final order server-side from fresh stock/fees/offers, and verify provider webhooks. Do not trust a typed UTR as proof of settlement.

The payment-record migration revokes public insertion and limits merchant updates to status/review fields with shop membership RLS. Existing records remain accessible to assigned merchants. Merchant payment APIs now require Supabase Auth and assignment; URL keys and development bypasses were removed. An assigned merchant's review is recorded as such; it is not bank settlement verification.

The frozen `POST /api/compare` JSON shape and calculations are preserved. `priceSource` now follows the actual source instead of claiming generated sample offers are verified live.
