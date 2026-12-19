import { describe, expect, it } from "vitest";
import { parseMerchantUpdate, parsePricePaise } from "./merchant-prices";

describe("merchant price validation", () => {
  it("converts decimal rupees to integer paise without floating math", () => {
    expect(parsePricePaise("65")).toBe(6500);
    expect(parsePricePaise("65.5")).toBe(6550);
    expect(parsePricePaise("65.05")).toBe(6505);
    expect(parsePricePaise("0.001")).toBeNull();
    expect(parsePricePaise("-1")).toBeNull();
  });
  it("rejects invalid server updates", () => {
    expect(parseMerchantUpdate({ pricePaise: 6505, inStock: false })).toEqual({ pricePaise: 6505, inStock: false });
    expect(() => parseMerchantUpdate({ pricePaise: 65.5, inStock: true })).toThrow();
    expect(() => parseMerchantUpdate({ pricePaise: 0, inStock: true })).toThrow();
    expect(() => parseMerchantUpdate({ pricePaise: 6500, inStock: "true" })).toThrow();
  });
});
