import { describe, expect, it } from "vitest";
import { compareBasket } from "./compare";
import { demoRequest } from "./demo-data";
import { mergePilotCatalog, type PilotOfferRow } from "./pilot-catalog";

const shop = [{ id: "pilot-local", name: "Pilot Local Shop", delivery_fee_paise: 0 }];
const seed: PilotOfferRow[] = [
  { id: "pilot-rice-1kg", shop_id: "pilot-local", product_id: "rice", package_quantity: 1000, price_paise: 9500, in_stock: true, price_source: "demo_seed", observed_at: "2026-10-13T10:00:00Z" },
  { id: "pilot-oil-1l", shop_id: "pilot-local", product_id: "oil", package_quantity: 1000, price_paise: 18000, in_stock: true, price_source: "demo_seed", observed_at: "2026-10-13T10:00:00Z" },
  { id: "pilot-milk-1l", shop_id: "pilot-local", product_id: "milk", package_quantity: 1000, price_paise: 9000, in_stock: true, price_source: "demo_seed", observed_at: "2026-10-13T10:00:00Z" },
];

describe("pilot catalogue overlay", () => {
  it("keeps seeded prices labelled demo and preserves the demo winner", () => {
    const merged = mergePilotCatalog(shop, seed);
    expect(merged.priceSource).toBe("sample-unverified");
    expect(merged.pilotShopUpdatedAt).toBeNull();
    expect(compareBasket(demoRequest, merged.catalog).cheapestPayableNow.payableNowPaise).toBe(33200);
  });

  it("uses a merchant rice edit in the customer's basket math", () => {
    const before = mergePilotCatalog(shop, seed);
    const after = mergePilotCatalog(shop, [{ ...seed[0], price_paise: 100, price_source: "merchant", observed_at: "2026-10-13T11:00:00Z" }, ...seed.slice(1)]);
    const beforePilot = compareBasket(demoRequest, before.catalog).oneShopPlans.find((plan) => plan.shopIds[0] === "pilot-local");
    const afterPilot = compareBasket(demoRequest, after.catalog).oneShopPlans.find((plan) => plan.shopIds[0] === "pilot-local");
    expect(beforePilot?.payableNowPaise).toBe(46000);
    expect(afterPilot?.payableNowPaise).toBe(27200);
    expect(after.priceSource).toBe("merchant-and-demo");
    expect(after.pilotShopUpdatedAt).toBe("2026-10-13T11:00:00Z");
  });

  it("excludes an out-of-stock pack from recommendations", () => {
    const merged = mergePilotCatalog(shop, [seed[0], seed[1], { ...seed[2], in_stock: false }]);
    const result = compareBasket(demoRequest, merged.catalog);
    expect(result.oneShopPlans.some((plan) => plan.shopIds[0] === "pilot-local")).toBe(false);
    expect(result.cheapestPayableNow.lines.some((line) => line.offerId === "pilot-milk-1l")).toBe(false);
  });
});
