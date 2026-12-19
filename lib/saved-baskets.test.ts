import { describe, expect, it } from "vitest";
import { parseSaveBasket, reopenBasketUrl } from "./saved-baskets";

const demo = {
  name: "Weekly groceries",
  items: [
    { productId: "rice", requiredQuantity: 2000 },
    { productId: "oil", requiredQuantity: 1000 },
    { productId: "milk", requiredQuantity: 1000 },
  ],
  paymentMethod: "upi",
  upiOfferEligible: false,
  budgetPaise: 35000,
};

describe("saved baskets", () => {
  it("keeps the exact quantities and demo offer state when reopened", () => {
    const basket = parseSaveBasket(demo);
    const url = new URL(reopenBasketUrl(basket), "http://localhost:3000");
    expect(url.pathname).toBe("/compare");
    expect(url.searchParams.get("eligible")).toBe("off");
    expect(url.searchParams.get("rice")).toBe("2000");
    expect(url.searchParams.get("budget")).toBe("350");
  });

  it("rejects duplicate, unknown, or nonintegral products before storage", () => {
    expect(() => parseSaveBasket({ ...demo, items: [...demo.items, demo.items[0]] })).toThrow();
    expect(() => parseSaveBasket({ ...demo, items: [{ productId: "not-sold", requiredQuantity: 1 }] })).toThrow();
    expect(() => parseSaveBasket({ ...demo, items: [{ productId: "milk", requiredQuantity: 1.5 }] })).toThrow();
  });

  it("rejects invalid budget and empty baskets", () => {
    expect(() => parseSaveBasket({ ...demo, budgetPaise: -1 })).toThrow();
    expect(() => parseSaveBasket({ ...demo, items: [] })).toThrow();
  });
});
