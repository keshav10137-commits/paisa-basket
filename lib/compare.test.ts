import { describe, expect, it } from "vitest";
import { compareBasket, CompareError, normalizeQuantity } from "./compare";
import { demoCatalog, demoRequest } from "./demo-data";
import type { Catalog } from "./types";

const shopPlan = (paymentMethod: "upi" | "card" | "cash", shopId: string) => {
  const result = compareBasket({ ...demoRequest, paymentMethod });
  return result.oneShopPlans.find((plan) => plan.shopIds[0] === shopId)!;
};

describe("quantity normalization and whole packs", () => {
  it("converts compatible mixed units to the API's base units", () => {
    expect(normalizeQuantity(2, "kg", "g")).toBe(2000);
    expect(normalizeQuantity(750, "g", "g")).toBe(750);
    expect(normalizeQuantity(1.2, "l", "ml")).toBe(1200);
    expect(normalizeQuantity(250, "ml", "ml")).toBe(250);
    expect(() => normalizeQuantity(1, "l", "g")).toThrow(CompareError);
  });

  it("buys the minimum whole packs and records surplus", () => {
    const shopB = shopPlan("upi", "shop-b");
    const milk = shopB.lines.find((line) => line.productId === "milk")!;
    expect(milk).toMatchObject({ packageCount: 2, purchasedQuantity: 1200, requiredQuantity: 1000, surplusQuantity: 200, lineTotalPaise: 6200 });
    expect(shopB.lines.find((line) => line.productId === "rice")?.packageCount).toBe(1);
  });
});

describe("payable-now comparison", () => {
  it("matches the README's UPI demo totals and picks Shop B", () => {
    const result = compareBasket(demoRequest);
    const shopA = result.oneShopPlans.find((plan) => plan.shopIds[0] === "shop-a")!;
    const shopB = result.oneShopPlans.find((plan) => plan.shopIds[0] === "shop-b")!;
    expect(shopA.payableNowPaise).toBe(33900);
    expect(shopB.itemsPaise).toBe(32200);
    expect(shopB.deliveryPaise).toBe(3500);
    expect(shopB.instantDiscountPaise).toBe(2500);
    expect(shopB.payableNowPaise).toBe(33200);
    expect(result.cheapestPayableNow.id).toBe(shopB.id);
    expect(result.cheapestOneShop?.id).toBe(shopB.id);
  });

  it("charges delivery once per used shop and checks the discount on that shop's subtotal", () => {
    const expectedMixed = "milk:b-milk:2|oil:a-oil:1|rice:b-rice:1";
    // The mixed assignment costs 140 + 110 + 62 + 35, with no UPI discount.
    const riceMilkOnly: Catalog = {
      ...demoCatalog,
      offers: demoCatalog.offers.filter((offer) => ["a-oil", "b-rice", "b-milk"].includes(offer.id)),
    };
    const split = compareBasket(demoRequest, riceMilkOnly).cheapestPayableNow;
    expect(split.id).toBe(expectedMixed);
    expect(split.shopIds).toEqual(["shop-a", "shop-b"]);
    expect(split.deliveryPaise).toBe(3500);
    expect(split.instantDiscountPaise).toBe(0);
    expect(split.payableNowPaise).toBe(34700);
  });

  it("keeps future card cashback separate and lets Shop A win without the instant offer", () => {
    const result = compareBasket({ ...demoRequest, paymentMethod: "card" });
    const shopB = result.oneShopPlans.find((plan) => plan.shopIds[0] === "shop-b")!;
    expect(shopB.payableNowPaise).toBe(35700);
    expect(shopB.futureCashbackPaise).toBe(2000);
    expect(shopB.instantDiscountPaise).toBe(0);
    expect(result.cheapestPayableNow.shopIds).toEqual(["shop-a"]);
    expect(result.cheapestPayableNow.payableNowPaise).toBe(33900);
    expect(shopPlan("cash", "shop-b").payableNowPaise).toBe(35700);
  });
});

describe("incomplete baskets", () => {
  it("rejects an unknown or unavailable product rather than ranking partial plans", () => {
    expect(() => compareBasket({ items: [...demoRequest.items, { productId: "sugar", requiredQuantity: 1000 }], paymentMethod: "upi" })).toThrowError(CompareError);
    const unavailable: Catalog = { ...demoCatalog, offers: demoCatalog.offers.filter((offer) => offer.productId !== "milk") };
    expect(() => compareBasket(demoRequest, unavailable)).toThrowError(/No offer can fulfil milk/);
  });

  it("returns no one-shop winner when only a split can fill everything", () => {
    const splitOnly: Catalog = {
      ...demoCatalog,
      offers: demoCatalog.offers.filter((offer) => ["a-oil", "b-rice", "b-milk"].includes(offer.id)),
    };
    const result = compareBasket(demoRequest, splitOnly);
    expect(result.cheapestOneShop).toBeNull();
    expect(result.oneShopPlans).toEqual([]);
    expect(result.cheapestPayableNow.lines).toHaveLength(3);
  });
});

describe("large basket scalability", () => {
  it("compares 12-item baskets quickly without combinatorial timeouts", () => {
    const items = demoCatalog.products.slice(0, 12).map((product) => ({
      productId: product.id,
      requiredQuantity: 1000,
    }));
    const start = Date.now();
    const result = compareBasket({ items, paymentMethod: "upi" });
    const elapsedMs = Date.now() - start;
    expect(result.cheapestPayableNow.lines).toHaveLength(12);
    if (result.cheapestOneShop) {
      expect(result.cheapestPayableNow.payableNowPaise).toBeLessThanOrEqual(
        result.cheapestOneShop.payableNowPaise,
      );
    }
    expect(elapsedMs).toBeLessThan(2000);
  });
});
