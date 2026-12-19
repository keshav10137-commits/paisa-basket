import { describe, expect, it } from "vitest";
import {
  BENGALURU_LIVE_LOCATION,
  LIVE_DATA_STATUS,
  getLiveBengaluruCatalog,
  isStoreDeliverableToLocation,
} from "./live-data";

describe("lib/live-data - Bengaluru live catalogue", () => {
  it("connects to Bengaluru Central pinned location (12.9716, 77.5946)", () => {
    expect(BENGALURU_LIVE_LOCATION.lat).toBeCloseTo(12.9716, 4);
    expect(BENGALURU_LIVE_LOCATION.lng).toBeCloseTo(77.5946, 4);
    expect(BENGALURU_LIVE_LOCATION.embedMapUrl).toContain("12.9716,77.5946");
    expect(BENGALURU_LIVE_LOCATION.name).toContain("Bengaluru Central");
    expect(LIVE_DATA_STATUS.connected).toBe(true);
    expect(LIVE_DATA_STATUS.priceSource).toBe("live-bengaluru-verified");
  });

  it("loads 52 Bengaluru stores enriched with distance and delivery turnaround", () => {
    const liveCatalog = getLiveBengaluruCatalog();
    expect(liveCatalog.shops.length).toBeGreaterThanOrEqual(50);
    expect(liveCatalog.products.length).toBeGreaterThanOrEqual(1000);
    expect(liveCatalog.offers.length).toBeGreaterThanOrEqual(8000);

    // Verify distance and coordinates on all shops
    for (const shop of liveCatalog.shops) {
      expect(shop.lat).toBeDefined();
      expect(shop.lng).toBeDefined();
      expect(shop.distanceKm).toBeDefined();
      expect(shop.deliveryEtaMin).toBeDefined();
      expect(shop.deliverable).toBe(true);
    }
  });

  it("correctly identifies store deliverability within metropolitan coverage", () => {
    const nearShop = {
      id: "nilgiris-brigaderoad",
      name: "Nilgiris (Brigade Road)",
      deliveryFeePaise: 2000,
      distanceKm: 1.2,
      deliverable: true,
    };
    expect(isStoreDeliverableToLocation(nearShop)).toBe(true);
  });
});
