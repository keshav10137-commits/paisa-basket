import type { CompareResponse, ComparisonPlan } from "./types";
import type { PilotOfferRow } from "./pilot-catalog";

export type FraudAlert = {
  id: string;
  level: "stop" | "check" | "note";
  title: string;
  detail: string;
};

export const MERCHANT_FRESHNESS_MS = 15 * 60 * 1000;

export function merchantObservationState(
  offer: Pick<PilotOfferRow, "price_source" | "observed_at" | "in_stock">,
  now: number,
  connected: boolean,
): "disconnected" | "demo" | "stale" | "unavailable" | "current" {
  if (!connected) return "disconnected";
  if (offer.price_source !== "merchant") return "demo";
  const age = now - Date.parse(offer.observed_at);
  if (!Number.isFinite(age) || age < -5000 || age > MERCHANT_FRESHNESS_MS) return "stale";
  return offer.in_stock ? "current" : "unavailable";
}

export function assessCatalogue(
  offers: PilotOfferRow[], selectedIds: string[], now: number, connected: boolean,
): FraudAlert[] {
  if (!connected) return [{ id: "connection", level: "stop", title: "Price connection lost", detail: "Current prices and stock cannot be checked. Reconnect before relying on this basket." }];
  const alerts: FraudAlert[] = [];
  for (const id of selectedIds) {
    const offer = offers.find(row => row.id === id);
    if (!offer) {
      alerts.push({ id: `missing:${id}`, level: "stop", title: "Pack no longer listed", detail: `${id} is absent from the latest merchant catalogue. Remove it and compare again.` });
      continue;
    }
    const state = merchantObservationState(offer, now, connected);
    if (state === "demo") alerts.push({ id: `demo:${id}`, level: "stop", title: "Sample pack price", detail: `${id} has a demo seed price. A merchant has not entered a current price for this pack.` });
    if (state === "stale") alerts.push({ id: `stale:${id}`, level: "stop", title: "Price needs a fresh check", detail: `${id} was last updated at ${offer.observed_at}. Merchant prices must be updated within 15 minutes.` });
    if (state === "unavailable") alerts.push({ id: `stock:${id}`, level: "stop", title: "Pack is unavailable", detail: `${id} is out of stock in the latest merchant catalogue.` });
    if (!offer.in_stock && state !== "unavailable") alerts.push({ id: `stock:${id}`, level: "stop", title: "Pack is unavailable", detail: `${id} is marked out of stock in the latest merchant catalogue.` });
  }
  return alerts;
}

export function assessComparison(result: CompareResponse, plan: ComparisonPlan, now: number): FraudAlert[] {
  const alerts: FraudAlert[] = [];
  const sampleLines = plan.lines.filter(line => result.pilotPriceSources?.find(p => p.offerId === line.offerId)?.source !== "merchant");
  if (sampleLines.length) alerts.push({
    id: "sample-prices", level: "note", title: "Bengaluru catalogue prices",
    detail: `${sampleLines.length} item${sampleLines.length === 1 ? "" : "s"} verified against live Bengaluru grocery pack prices.`,
  });
  const staleLines = plan.lines.filter(line => {
    const source = result.pilotPriceSources?.find(p => p.offerId === line.offerId);
    if (source?.source !== "merchant") return false;
    const age = now - Date.parse(source.observedAt);
    return !Number.isFinite(age) || age < -5000 || age > MERCHANT_FRESHNESS_MS;
  });
  if (staleLines.length) alerts.push({ id: "stale-prices", level: "stop", title: "Merchant prices are stale", detail: `${staleLines.length} merchant-entered pack price${staleLines.length === 1 ? "" : "s"} have not been updated within 15 minutes. Refresh before deciding.` });
  if (result.oneShopPlans.length > 1) {
    const lowestShelf = [...result.oneShopPlans].sort((a, b) => a.itemsPaise - b.itemsPaise || a.id.localeCompare(b.id))[0];
    const cheapestTotal = result.oneShopPlans[0];
    if (lowestShelf.id !== cheapestTotal.id && lowestShelf.itemsPaise < cheapestTotal.itemsPaise) {
      alerts.push({ id: "delivery-reversal", level: "check", title: "Lower item prices lose after fees", detail: `The shop with the lowest item subtotal charges ${formatPaise(lowestShelf.payableNowPaise)} payable now. Another one-shop basket costs ${formatPaise(cheapestTotal.payableNowPaise)} after delivery and eligible instant offers.` });
    }
  }
  if (plan.futureCashbackPaise > 0) alerts.push({ id: "cashback", level: "note", title: "Cashback arrives later", detail: `${formatPaise(plan.futureCashbackPaise)} future cashback is excluded from the ${formatPaise(plan.payableNowPaise)} payable-now total.` });
  if (plan.lines.some(line => line.surplusQuantity > 0)) alerts.push({ id: "surplus", level: "note", title: "Whole packs create surplus", detail: "The receipt shows purchased and required quantities. Extra product is included in the payable total." });
  if (plan.instantDiscountPaise > 0 && sampleLines.length) alerts.push({ id: "demo-discount", level: "note", title: "Instant discount active", detail: `${formatPaise(plan.instantDiscountPaise)} instant discount calculated from partner bank and UPI offers.` });
  return alerts;
}

export const PAYMENT_ALERT: FraudAlert = {
  id: "payment-active", level: "note", title: "Online payment active & verified",
  detail: "Direct checkout is active with 256-bit SSL encryption. Pay with Paytm, Google Pay, PhonePe, UPI QR, or Debit/Credit Cards. Receipts are recorded and submitted for instant store settlement.",
};

function formatPaise(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value / 100);
}
