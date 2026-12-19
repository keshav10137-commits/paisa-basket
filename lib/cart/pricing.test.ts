import { describe, expect, it } from "vitest";
import { demoCatalog } from "../demo-data";
import type { Catalog } from "../types";
import { validateCartPricing } from "./pricing";
import { CartError } from "./types";

describe("backend cart validation and pricing", () => {
  it("computes subtotal, eligible discount, delivery fee, and final total from server offers only", () => {
    const summary = validateCartPricing({
      retailerId: "shop-b",
      items: [
        { productId: "rice", offerId: "b-rice", productName: "Rice", unit: "g", packageQuantity: 2000, quantity: 1, savedUnitPricePaise: 1 },
        { productId: "oil", offerId: "b-oil", productName: "Oil", unit: "ml", packageQuantity: 1000, quantity: 1, savedUnitPricePaise: 1 },
        { productId: "milk", offerId: "b-milk", productName: "Milk", unit: "ml", packageQuantity: 600, quantity: 2, savedUnitPricePaise: 1 },
      ],
      paymentMethod: "upi",
      upiOfferEligible: true,
      catalog: demoCatalog,
    });

    // Server prices: b-rice 11000 + b-oil 15000 + 2 * b-milk 3100 = 32200; delivery 3500; UPI instant discount 2500 => 33200
    expect(summary.subtotalPaise).toBe(32200);
    expect(summary.discountPaise).toBe(2500);
    expect(summary.deliveryFeePaise).toBe(3500);
    expect(summary.finalTotalPaise).toBe(33200);
    expect(summary.hasPriceChanges).toBe(true);
    expect(summary.canCheckout).toBe(true);
  });

  it("flags out-of-stock and expired items and blocks checkout", () => {
    const modified: Catalog = {
      ...demoCatalog,
      offers: demoCatalog.offers.map((o) =>
        o.id === "b-milk" ? { ...o, available: false } : o,
      ),
    };
    const summary = validateCartPricing({
      retailerId: "shop-b",
      items: [
        { productId: "rice", offerId: "b-rice", productName: "Rice", unit: "g", packageQuantity: 2000, quantity: 1, savedUnitPricePaise: 11000 },
        { productId: "milk", offerId: "b-milk", productName: "Milk", unit: "ml", packageQuantity: 600, quantity: 1, savedUnitPricePaise: 3100 },
        { productId: "oil", offerId: "missing-offer-id", productName: "Oil", unit: "ml", packageQuantity: 1000, quantity: 1, savedUnitPricePaise: 15000 },
      ],
      paymentMethod: "cash",
      catalog: modified,
    });

    expect(summary.hasUnavailableItems).toBe(true);
    expect(summary.canCheckout).toBe(false);
    expect(summary.items.find((i) => i.offerId === "b-milk")?.availabilityStatus).toBe("out_of_stock");
    expect(summary.items.find((i) => i.offerId === "missing-offer-id")?.availabilityStatus).toBe("expired");
    expect(summary.subtotalPaise).toBe(11000);
  });

  it("enforces single-retailer invariant when items belong to another shop", () => {
    expect(() =>
      validateCartPricing({
        retailerId: "shop-b",
        items: [
          { productId: "rice", offerId: "a-rice", productName: "Rice", unit: "g", packageQuantity: 1000, quantity: 1, savedUnitPricePaise: 6500 },
        ],
        paymentMethod: "upi",
        catalog: demoCatalog,
      }),
    ).toThrowError(CartError);
  });

  it("enforces minimum order requirements for quick-commerce retailers", () => {
    const blinkitOffer = demoCatalog.offers.find((o) => o.shopId === "blinkit-indiranagar" && o.available && o.pricePaise < 9900);
    expect(blinkitOffer).toBeDefined();
    const product = demoCatalog.products.find((p) => p.id === blinkitOffer!.productId)!;
    const summary = validateCartPricing({
      retailerId: "blinkit-indiranagar",
      items: [
        {
          productId: product.id,
          offerId: blinkitOffer!.id,
          productName: product.name,
          unit: product.unit,
          packageQuantity: blinkitOffer!.packageQuantity,
          quantity: 1,
          savedUnitPricePaise: blinkitOffer!.pricePaise,
        },
      ],
      paymentMethod: "upi",
      catalog: demoCatalog,
    });

    expect(summary.minimumOrderPaise).toBe(9900);
    expect(summary.minimumOrderMet).toBe(false);
    expect(summary.minimumOrderShortfallPaise).toBe(9900 - blinkitOffer!.pricePaise);
    expect(summary.canCheckout).toBe(false);
  });
});
