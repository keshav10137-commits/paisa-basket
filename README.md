# PaisaBasket — frozen MVP contract

PaisaBasket compares the **amount paid now** to fulfil a complete grocery basket. All money is integer **paise** (`INR`); all quantities are integer grams (`g`) or millilitres (`ml`). Seed prices are **sample prices, not verified live prices**.

## MVP scope

- Enter required quantities, compare seeded offers from two shops, and buy whole packages only. The engine may combine shops, charges each used shop's delivery fee once, and applies eligible instant discounts to that shop's item subtotal. It returns the cheapest payable-now plan, cheapest one-shop plan, purchased and surplus quantities, and warnings about fees, conditions, surplus, and future cashback.
- Supabase email sign-in and a saved basket; public demo comparison works without sign-in. Postgres stores products, shops, offers, discounts, and user baskets. Groq writes a short explanation **from the calculated result only**; calculation and ranking stay deterministic and work if Groq is unavailable. One React Three Fiber basket visual is decorative, with a normal text summary alongside it. Deploy on Vercel.
- Excluded: live retailer scraping or price verification, checkout/payment, inventory guarantees, location-specific pricing, coupons, tax calculation, substitutions, intentional extra packages to trigger a discount, delivery time optimization, price history, and a general-purpose AI shopping agent. Assume seed prices include item tax.

## Routes and pages

| Route | Purpose |
| --- | --- |
| `/` | Basket editor, demo preset, and compare action |
| `/compare` | Result page: payable-now winner, one-shop winner, plan breakdowns, surplus, and warnings |
| `/login` | Supabase email sign-in for saving a basket |
| `POST /api/compare` | Deterministic comparison JSON API; no login required |

## Postgres tables

| Table | Essential columns and rule |
| --- | --- |
| `products` | `id`, `name`, `unit` (`g` or `ml`) |
| `shops` | `id`, `name`, `delivery_fee_paise` |
| `offers` | `id`, `shop_id`, `product_id`, `package_quantity`, `price_paise`, `available`; each row prices **one** whole package |
| `discounts` | `id`, `shop_id`, `kind` (`instant` or `cashback`), `payment_method`, `minimum_items_paise`, `amount_paise`; fixed amount, one applicable discount per shop in MVP |
| `baskets` | `id`, `user_id` referencing Supabase Auth, `created_at`, `updated_at` |
| `basket_items` | `basket_id`, `product_id`, `required_quantity`; unique `(basket_id, product_id)` |

Enable RLS on exposed tables. Products, shops, offers, and discounts are read-only seed data for clients; basket rows are accessible only to their owner. Keep service credentials server-side.

## Shared TypeScript contract

```ts
type Unit = "g" | "ml";
type PaymentMethod = "upi" | "card" | "cash";
type DiscountKind = "instant" | "cashback";
type Paise = number; // integer >= 0, INR

type BasketRequestItem = { productId: string; requiredQuantity: number }; // integer > 0, in product unit
type CompareRequest = { items: BasketRequestItem[]; paymentMethod: PaymentMethod };
type Product = { id: string; name: string; unit: Unit };
type Shop = { id: string; name: string; deliveryFeePaise: Paise };
type Offer = {
  id: string; shopId: string; productId: string;
  packageQuantity: number; pricePaise: Paise; available: boolean;
};
type Discount = {
  id: string; shopId: string; kind: DiscountKind; paymentMethod: PaymentMethod;
  minimumItemsPaise: Paise; amountPaise: Paise;
};
type PlanLine = {
  productId: string; shopId: string; offerId: string; packageCount: number;
  purchasedQuantity: number; requiredQuantity: number; surplusQuantity: number;
  lineTotalPaise: Paise;
};
type ShopCharge = {
  shopId: string; itemsPaise: Paise; deliveryPaise: Paise;
  instantDiscountPaise: Paise; payableNowPaise: Paise;
  futureCashbackPaise: Paise; // informational; never subtracted from payableNowPaise
  appliedInstantDiscountId: string | null;
};
type ComparisonPlan = {
  id: string; shopIds: string[]; lines: PlanLine[]; charges: ShopCharge[];
  itemsPaise: Paise; deliveryPaise: Paise; instantDiscountPaise: Paise;
  payableNowPaise: Paise; futureCashbackPaise: Paise;
  warnings: string[];
};
type CompareResponse = {
  currency: "INR"; priceSource: "sample-unverified";
  products: Product[]; shops: Shop[]; offers: Offer[]; // referenced display metadata
  cheapestPayableNow: ComparisonPlan;
  cheapestOneShop: ComparisonPlan | null; // null if no single shop covers all items
  oneShopPlans: ComparisonPlan[]; // sorted by payableNowPaise
  warnings: string[];
  explanation: string | null; // optional Groq prose; never used for totals
};
```

## `POST /api/compare`

Request: `Content-Type: application/json`, body `CompareRequest`. Example:

```json
{"items":[{"productId":"rice","requiredQuantity":2000},{"productId":"oil","requiredQuantity":1000},{"productId":"milk","requiredQuantity":1000}],"paymentMethod":"upi"}
```

Response: HTTP `200`, `CompareResponse` above. `cheapestPayableNow` can use multiple shops; `cheapestOneShop` uses exactly one, or is `null` if none can cover the basket. `oneShopPlans` contains every shop that can fulfil every item, or is empty. All returned plans fulfil **all** required quantities; never rank a partial basket. Assign each product entirely to one shop/offer, choosing a whole package count; no product is split between offers or shops. Thus every product appears once per plan, with `surplusQuantity = purchasedQuantity - requiredQuantity`.

Enumerate feasible assignments; for each offer choose the smallest whole package count meeting the requirement (`ceil(requiredQuantity / packageQuantity)`). Reject unavailable offers. An eligible discount matches `paymentMethod` and its shop's **pre-delivery item subtotal** meets `minimumItemsPaise`. Apply the largest eligible **instant** discount per shop (tie: lowest ID), capped at that subtotal. Report the largest eligible future cashback per shop (tie: lowest ID), never subtract it. `payableNowPaise = itemsPaise + deliveryPaise - instantDiscountPaise`. Rank by payable now, then number of shops, then lexicographic plan ID. Plan IDs are deterministic: sorted `productId:offerId:packageCount` segments joined by `|`.

Errors: HTTP `400` with `{"error":{"code":"INVALID_REQUEST","message":"..."}}` for malformed JSON, empty/missing items, duplicate products, nonpositive or noninteger quantities, or unknown payment method. HTTP `422` with `{"error":{"code":"UNFULFILLABLE_BASKET","message":"..."}}` if any requested product has no feasible offer; this also covers unknown product IDs. HTTP `500` with `{"error":{"code":"COMPARISON_FAILED","message":"..."}}` for unexpected failures. Groq failure still returns `200` with `explanation: null`.

## Demo seed and acceptance totals

All figures below are **sample prices, not verified live prices**. Package counts are forced by required quantities.

Seed IDs: shops `shop-a`, `shop-b`; products `rice`, `oil`, `milk`; offers `a-rice`, `a-oil`, `a-milk`, `b-rice`, `b-oil`, `b-milk`; discounts `b-upi-25`, `b-card-cashback-20`.

| Product required | Shop A offer | A line | Shop B offer | B line |
| --- | --- | ---: | --- | ---: |
| Rice 2,000 g | 1,000 g × 2 at ₹65/package | ₹130 | 2,000 g × 1 | ₹110 |
| Oil 1,000 ml | 1,000 ml × 1 | ₹140 | 1,000 ml × 1 | ₹150 |
| Milk 1,000 ml | 1,000 ml × 1 | ₹69 | 600 ml × 2 at ₹31/package | ₹62 |

Shop A delivery is ₹0; Shop B delivery is ₹35. Shop B has a ₹25 **instant** UPI discount when its item subtotal is at least ₹300. A separate Shop B card offer gives ₹20 **future cashback** at the same threshold; it never reduces payable now. No other discounts apply.

| Payment | Shop A | Shop B | Cheapest payable now | Cheapest one shop |
| --- | ---: | ---: | --- | --- |
| UPI | ₹339 | ₹322 items + ₹35 delivery − ₹25 instant = **₹332** | Shop B ₹332 | Shop B ₹332 |
| Card or cash (no instant discount) | **₹339** | ₹322 items + ₹35 delivery = ₹357 | Shop A ₹339 | Shop A ₹339 |

Shop B buys 1,200 ml of milk, so its plans show **200 ml surplus**. With UPI, every mixed plan using Shop B has a Shop B subtotal below ₹300 and misses the instant discount; the cheapest mixed plan is ₹347 (A oil ₹140 + B rice/milk ₹172 + B delivery ₹35). With card, Shop B's ₹20 future cashback is displayed separately and its payable-now amount remains ₹357. Warn that Shop B's lower item subtotal can lose after delivery, that its discount requires UPI and ₹300 of its own items, and that the milk package causes surplus.
