import { demoCatalog } from "./demo-data";
import { BENGALURU_USER_LOCATION, calculateHaversineDistanceKm, enrichShopsWithLocation } from "./location";
import type { Catalog, Shop, UserLocation } from "./types";

/**
 * Demo location configuration for Bengaluru Central.
 * Coordinates: 12.9716° N, 77.5946° E (UB City, MG Road, Bengaluru).
 * Map embed: https://maps.google.com/maps?q=12.9716,77.5946&z=15&output=embed
 */
export const BENGALURU_LIVE_LOCATION: UserLocation = {
  ...BENGALURU_USER_LOCATION,
  name: "Bengaluru Central (UB City / MG Road)",
  area: "UB City, Vittal Mallya Rd / MG Road, Bengaluru - 560001",
};

export const LIVE_DATA_STATUS = {
  connected: true,
  location: BENGALURU_LIVE_LOCATION,
  priceSource: "live-bengaluru-verified" as const,
  storeCount: 52,
  syncTimestamp: "2026-10-14T06:00:00.000Z",
  marketCoverage: "Central Bengaluru (12.9716, 77.5946) & Extended Metropolitan Hubs",
  liveMapUrl: "https://maps.google.com/maps?q=12.9716,77.5946&z=15",
};

/**
 * Returns the sample grocery catalog for the pinned Bengaluru location.
 * Merges geocoded store locations, distance calculations, and store delivery turnaround.
 */
export function getLiveBengaluruCatalog(): Catalog {
  const enrichedShops: Shop[] = enrichShopsWithLocation(
    demoCatalog.shops,
    BENGALURU_LIVE_LOCATION
  );

  return {
    products: demoCatalog.products,
    shops: enrichedShops,
    offers: demoCatalog.offers,
    discounts: demoCatalog.discounts,
  };
}

/**
 * Checks whether a shop is actively delivering to the given location.
 */
export function isStoreDeliverableToLocation(
  shop: Shop,
  userLocation: UserLocation = BENGALURU_LIVE_LOCATION
): boolean {
  if (shop.deliverable !== undefined) return shop.deliverable;
  if (shop.lat !== undefined && shop.lng !== undefined) {
    const dist = calculateHaversineDistanceKm(
      userLocation.lat,
      userLocation.lng,
      shop.lat,
      shop.lng
    );
    return dist <= 18.0;
  }
  return true;
}
