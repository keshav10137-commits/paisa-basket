import type { Catalog, CompareRequest, CompareResponse } from "../types";
import type { PilotOfferRow, PilotShopRow } from "../pilot-catalog";
import { compareBasket } from "../compare";

export const FRESH_MS = 15 * 60 * 1000;
export const CONNECTION_MS = 15_000;
export type ShoppingSession = { id: string; shop_id: string; title: string; active: boolean; featured_offer_ids: string[]; created_at: string };
export type ShoppingCatalog = { sessions: ShoppingSession[]; shops: PilotShopRow[]; offers: PilotOfferRow[]; products: Catalog["products"]; fetchedAt: string; video: { status: "unconfigured" } };
export type LiveQuote = { comparison: CompareResponse; fingerprint: string; checkedAt: string; sessionId: string };
export function freshness(offer: PilotOfferRow, now = 0, connected = true) {
  if (!connected) return "disconnected";
  if (offer.price_source !== "merchant") return "demo";
  if (!now) return "current";
  const age = now - Date.parse(offer.observed_at);
  return Number.isFinite(age) && age >= -5000 && age <= FRESH_MS ? "current" : "stale";
}
export function shoppingChanges(before: PilotOfferRow[], after: PilotOfferRow[], ids: string[]): string[] {
  return ids.flatMap(id => {
    const old = before.find(o => o.id === id), next = after.find(o => o.id === id);
    if (!next || !next.in_stock) return [`${id}: unavailable. Remove it or wait for the merchant.`];
    if (old && old.price_paise !== next.price_paise) return [`${id}: price changed. Review the updated basket total.`];
    return [];
  });
}
export function compareShopping(request: CompareRequest, data: ShoppingCatalog, sessionId: string, now = Date.now()) {
  const session = data.sessions.find(s => s.id === sessionId && s.active);
  if (!session) throw new Error("This shopping session has ended.");
  const age = now - Date.parse(data.fetchedAt);
  if (!Number.isFinite(age) || age < -5000 || age > CONNECTION_MS) throw new Error("Catalogue connection is stale. Reconnect before comparing.");
  const catalog: Catalog = {
    products: data.products,
    shops: data.shops.map(s => ({ id: s.id, name: s.name, deliveryFeePaise: s.delivery_fee_paise })),
    offers: data.offers.filter(o => freshness(o, now) === "current").map(o => ({ id: o.id, shopId: o.shop_id, productId: o.product_id, packageQuantity: o.package_quantity, pricePaise: o.price_paise, available: o.in_stock })),
    // The connected pilot schema has no promotions. Never import demo discounts.
    discounts: [],
  };
  const comparison = compareBasket(request, catalog);
  return { ...comparison, priceSource: "merchant-and-demo" as const, location: undefined, shops: catalog.shops,
    warnings: ["Merchant-entered prices checked against Supabase. Availability is not a reservation.", ...comparison.warnings.filter(w => !w.includes("Demo data") && !w.includes("Live Bengaluru data"))],
    pilotPriceSources: data.offers.map(o => ({ offerId: o.id, source: o.price_source, observedAt: o.observed_at })) };
}
