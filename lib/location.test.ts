import { describe, expect, it } from "vitest";
import {
  BENGALURU_USER_LOCATION,
  calculateDeliveryEta,
  calculateHaversineDistanceKm,
  enrichShopsWithLocation,
} from "./location";
import type { Shop } from "./types";

describe("lib/location - Bengaluru geocoding and proximity", () => {
  it("has Bengaluru Central as default coordinates (12.9716, 77.5946)", () => {
    expect(BENGALURU_USER_LOCATION.lat).toBeCloseTo(12.9716, 4);
    expect(BENGALURU_USER_LOCATION.lng).toBeCloseTo(77.5946, 4);
    expect(BENGALURU_USER_LOCATION.embedMapUrl).toContain("12.9716,77.5946");
    expect(BENGALURU_USER_LOCATION.embedMapUrl).toContain("output=embed");
  });

  it("calculates accurate Haversine distances in kilometers", () => {
    // Distance between Bengaluru Central (12.9716, 77.5946) and Brigade Road (12.9716, 77.6060) is ~1.2 km
    const distBrigade = calculateHaversineDistanceKm(12.9716, 77.5946, 12.9716, 77.606);
    expect(distBrigade).toBeGreaterThan(0.5);
    expect(distBrigade).toBeLessThan(2.0);

    // Distance to itself should be 0
    expect(calculateHaversineDistanceKm(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
  });

  it("calculates delivery ETAs proportional to distance", () => {
    expect(calculateDeliveryEta(1.5)).toBe(15);
    expect(calculateDeliveryEta(4.0)).toBe(25);
    expect(calculateDeliveryEta(7.5)).toBe(35);
    expect(calculateDeliveryEta(11.0)).toBe(50);
    expect(calculateDeliveryEta(15.0)).toBe(90);
  });

  it("enriches shops with distance, locality, and delivery feasibility", () => {
    const rawShops: Shop[] = [
      { id: "nilgiris-brigaderoad", name: "Nilgiris (Brigade Road)", deliveryFeePaise: 2000 },
      { id: "shop-a", name: "Shop A", deliveryFeePaise: 0 },
    ];

    const enriched = enrichShopsWithLocation(rawShops, BENGALURU_USER_LOCATION);

    expect(enriched).toHaveLength(2);
    expect(enriched[0].distanceKm).toBeDefined();
    expect(enriched[0].deliveryEtaMin).toBeDefined();
    expect(enriched[0].locality).toBe("Brigade Road");
    expect(enriched[0].deliverable).toBe(true);
    expect(enriched[0].lat).toBeCloseTo(12.9716, 3);
  });
});
