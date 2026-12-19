import { describe, it, expect } from "vitest";
import { advanceSavings, emptySavings, expiryStage, parseRupees, restoreSavings, savingsSummary, validDiscountTime } from "./savings";
import { compareBasket } from "./compare";
import { demoCatalog, demoRequest } from "./demo-data";
import type { PilotOfferRow } from "./pilot-catalog";
const now = Date.parse("2026-10-13T10:00:00Z");
const offer: PilotOfferRow = { id: "watched", shop_id: "pilot", product_id: "rice", package_quantity: 1000, price_paise: 6000, in_stock: true, price_source: "merchant", observed_at: new Date(now).toISOString() };
const state = () => ({ ...emptySavings(), watches: [{ offerId: "watched", label: "Rice 1 kg", baselinePaise: 7000, lastPaise: 7000, targetPaise: 6500, packageQuantity: 1000, packs: 1, confirmed: true }] });
describe("savings alerts", () => {
 it("detects a fresh price drop and target crossing once", () => {
   const next = advanceSavings(state(), [offer], now, true);
   expect(next.alerts).toHaveLength(2);
   expect(next.watches[0].lastPaise).toBe(6000);
   expect(advanceSavings(next, [offer], now+1000, true)).toBe(next);
 });
 it("establishes a fresh baseline before claiming savings from a seed or stale watch", () => {
   const initial = state(); initial.watches[0].confirmed = false;
   const next = advanceSavings(initial, [offer], now, true);
   expect(next.alerts).toHaveLength(0);
   expect(next.watches[0].confirmed).toBe(true);
 });
 it("does not advertise stale, sample, disconnected, unavailable or different-sized packs", () => {
   for (const row of [{ ...offer, price_source: "demo_seed" as const }, { ...offer, in_stock: false }, { ...offer, observed_at: "2020-01-01" }, { ...offer, package_quantity: 2000 }, { ...offer, observed_at: "invalid" }]) expect(advanceSavings(state(), [row], now, true).alerts).toHaveLength(0);
   expect(advanceSavings(state(), [offer], now, false).alerts).toHaveLength(0);
 });
 it("handles price rises without savings alerts and later drops", () => {
   const risen = advanceSavings(state(), [{ ...offer, price_paise: 8000 }], now, true);
   expect(risen.alerts).toHaveLength(0);
   expect(advanceSavings(risen, [offer], now, true).alerts).toHaveLength(2);
 });
 it("generates both types of expiry reminder and deduplicates them", () => {
   const initial = { ...emptySavings(), reminders: [ { id: "p", label: "Milk", kind: "product" as const, expiresAt: new Date(now+1000).toISOString() }, { id: "o", label: "Offer", kind: "offer" as const, expiresAt: new Date(now-1).toISOString() } ] };
   const next = advanceSavings(initial, [], now, false);
   expect(next.alerts).toHaveLength(2);
   expect(advanceSavings(next, [], now, false)).toBe(next);
 });
 it("uses exact expiry boundaries and rejects unknown dates", () => {
   expect(expiryStage(new Date(now).toISOString(), now)).toBe("expired");
   expect(expiryStage(new Date(now+86400000).toISOString(), now)).toBe("today");
   expect(expiryStage(new Date(now+2*86400000).toISOString(), now)).toBe("soon");
   expect(expiryStage("invalid", now)).toBe("unknown");
 });
 it("parses paise exactly and rejects invalid inputs", () => {
   expect(parseRupees("65.09")).toBe(6509);
   for (const input of ["-1", "1.001", "Infinity", "", "1e3"]) expect(() => parseRupees(input)).toThrow();
   expect(restoreSavings("broken")).toEqual(emptySavings());
   expect(restoreSavings(JSON.stringify(state()))).toEqual(state());
 });
 it("keeps cashback separate and computes budget from payable now", () => {
   const result = compareBasket({ ...demoRequest, paymentMethod: "card" }, demoCatalog, now);
   expect(savingsSummary(result, 35000)).toMatchObject({ payablePaise: 33900, budgetRemainingPaise: 1100, instantPaise: 0 });
 });
 it("excludes expired or not-yet-started discounts without changing the request contract", () => {
   const catalog = { ...demoCatalog, discounts: demoCatalog.discounts.map(d => ({ ...d, expiresAt: new Date(now).toISOString() })) };
   expect(compareBasket(demoRequest, catalog, now).cheapestPayableNow.payableNowPaise).toBe(33900);
   expect(compareBasket(demoRequest, catalog, now-1).cheapestPayableNow.payableNowPaise).toBe(33200);
   expect(validDiscountTime({ startsAt: new Date(now+1).toISOString() }, now)).toBe(false);
   expect(validDiscountTime({ expiresAt: "bad" }, now)).toBe(false);
 });
});
