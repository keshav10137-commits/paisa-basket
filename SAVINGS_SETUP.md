# Smart savings

Open `/savings` from the main navigation.

- Set a basket budget; watch existing Supabase merchant packs at a target price. The savings comparison uses the existing `/api/compare` request and response and includes its labeled demo catalogue. Savings are measured against the cheapest one-shop basket, not an invented list price. UPI is used on this page; the basket builder supports other payment methods.
- Price watches detect downward changes and target crossings for the same pack only. Observations must be merchant-entered, in stock, connected and at most 15 minutes old. Demo seed values never trigger price-drop notifications. The source and observation time are displayed.
- Product and payment-offer reminders use dates entered by the customer, stored as ISO timestamps from their device timezone. Reminders appear within 3 days, within 24 hours, and once the date passes. These dates do not modify merchant prices, validate offer terms, or certify food safety.
- The engine accepts optional trusted `Discount.startsAt` / `Discount.expiresAt` timestamps. Start is inclusive, expiry exclusive. Invalid timestamps are ineligible; undated existing demo discounts retain their original behavior. The connected pilot currently supplies no discount-expiry or product-expiry fields. No dates are invented and no new demo expiry data is seeded.
- Watches, budget, reminders, read state and deduplication IDs persist in localStorage on this browser/device. They are not account-synced. Do not use this storage for secrets.
- Browser notifications require the explicit Enable button, browser permission and HTTPS (localhost also works). They run only while the Savings page remains open; browser/OS restrictions may prevent delivery. In-app alerts remain available. Enable for each page visit; Mute stops browser alerts for that visit. There is no service worker, background scheduler, email, SMS, push provider or new API credential.

Verification: `npm test`, `npm run lint`, `npm run build`. Savings tests cover exact paise parsing, malformed device storage, fresh price drops, target crossing, duplicate suppression, stale/demo/out-of-stock observations, package-size changes, expiry boundaries, budget totals, future cashback separation, and expired discount exclusion.
