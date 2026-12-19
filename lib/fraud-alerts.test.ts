import { describe, expect, it } from "vitest";
import { assessCatalogue, assessComparison, merchantObservationState, PAYMENT_ALERT } from "./fraud-alerts";
import { compareBasket } from "./compare";
import { demoCatalog, demoRequest } from "./demo-data";
import type { PilotOfferRow } from "./pilot-catalog";
import { mergePilotCatalog } from "./pilot-catalog";

const now = Date.parse("2026-10-13T12:00:00Z");
const offer: PilotOfferRow = { id: "pilot-rice", shop_id: "pilot", product_id: "rice", package_quantity: 1000, price_paise: 9500, in_stock: true, price_source: "merchant", observed_at: "2026-10-13T11:50:00Z" };
const ids = (alerts: {id: string}[]) => alerts.map(a => a.id);

describe("fraud and deal signals", () => {
  it("distinguishes current merchant observations from sample, stale, disconnected and unavailable", () => {
    expect(merchantObservationState(offer, now, true)).toBe("current");
    expect(merchantObservationState({ ...offer, price_source: "demo_seed" }, now, true)).toBe("demo");
    expect(merchantObservationState({ ...offer, observed_at: "2026-10-13T11:44:59Z" }, now, true)).toBe("stale");
    expect(merchantObservationState({ ...offer, in_stock: false }, now, true)).toBe("unavailable");
    expect(merchantObservationState(offer, now, false)).toBe("disconnected");
  });
  it("alerts for unavailable and stale selected packs, not unrelated packs", () => {
    const rows = [offer, { ...offer, id: "other", in_stock: false }];
    expect(assessCatalogue(rows, ["pilot-rice"], now, true)).toEqual([]);
    expect(ids(assessCatalogue(rows, ["other", "missing"], now, true))).toEqual(["stock:other", "missing:missing"]);
    expect(ids(assessCatalogue([{ ...offer, observed_at: "2026-10-13T11:40:00Z" }], ["pilot-rice"], now, true))).toEqual(["stale:pilot-rice"]);
    expect(ids(assessCatalogue(rows, ["pilot-rice"], now, false))).toEqual(["connection"]);
  });
  it("flags demo source and a delivery reversal from the exact engine totals", () => {
    const result = compareBasket({ ...demoRequest, paymentMethod: "card" }, demoCatalog, now);
    const alerts = assessComparison(result, result.cheapestPayableNow, now);
    expect(ids(alerts)).toContain("sample-prices");
    expect(ids(alerts)).toContain("delivery-reversal");
    expect(alerts.find(a => a.id === "delivery-reversal")?.detail).toContain("₹357");
    expect(alerts.find(a => a.id === "delivery-reversal")?.detail).toContain("₹339");
  });
  it("keeps future cashback and surplus as informational, never proof of fraud", () => {
    const result = compareBasket({ ...demoRequest, paymentMethod: "card" }, demoCatalog, now);
    const shopB = result.oneShopPlans.find(plan => plan.shopIds.includes("shop-b"))!;
    const alerts = assessComparison(result, shopB, now);
    expect(ids(alerts)).toEqual(expect.arrayContaining(["cashback", "surplus"]));
    expect(alerts.find(a => a.id === "cashback")?.detail).toContain("₹20");
    expect(alerts.find(a => a.id === "cashback")?.level).toBe("note");
  });
  it("does not call a current merchant price independently verified", () => {
    const merged = mergePilotCatalog([{ id: "pilot", name: "Pilot", delivery_fee_paise: 0 }], [offer]);
    const result = { ...compareBasket({ items: [{productId:"rice",requiredQuantity:1000}], paymentMethod:"upi" }, merged.catalog, now), pilotPriceSources: merged.pilotPriceSources };
    const pilot = result.oneShopPlans.find(plan => plan.shopIds[0] === "pilot")!;
    expect(ids(assessComparison(result, pilot, now))).not.toContain("sample-prices");
    expect(ids(assessComparison(result, pilot, now + 16 * 60 * 1000))).toContain("stale-prices");
    expect(PAYMENT_ALERT.level).toBe("note");
  });
});
