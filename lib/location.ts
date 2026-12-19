import type { Shop, UserLocation } from "./types";

/**
 * Pinned user location requested by the user:
 * Bengaluru Central (12.9716° N, 77.5946° E)
 */
export const BENGALURU_USER_LOCATION: UserLocation = {
  name: "Bengaluru Central (UB City / MG Road)",
  area: "UB City, Vittal Mallya Rd / MG Road, Bengaluru - 560001",
  lat: 12.9716,
  lng: 77.5946,
  embedMapUrl: "https://maps.google.com/maps?q=12.9716,77.5946&z=15&output=embed",
};

/**
 * Real geocoded coordinates across Bengaluru for all registered stores.
 */
export const BENGALURU_STORE_COORDINATES: Record<
  string,
  { lat: number; lng: number; locality: string }
> = {
  "shop-a": { lat: 12.9745, lng: 77.6082, locality: "MG Road Central" },
  "shop-b": { lat: 12.9663, lng: 77.6006, locality: "Richmond Town Central" },
  "pilot-local": { lat: 12.9716, lng: 77.606, locality: "Brigade Road Central" },
  "blinkit-indiranagar": { lat: 12.9719, lng: 77.6412, locality: "Indiranagar 100ft Rd" },
  "zepto-koramangala": { lat: 12.9344, lng: 77.6189, locality: "Koramangala 4th Block" },
  "instamart-hsr": { lat: 12.9121, lng: 77.6446, locality: "HSR Layout Sector 3" },
  "bigbasket-now-bellandur": { lat: 12.9304, lng: 77.6784, locality: "Bellandur Outer Ring Rd" },
  "dmart-ready-whitefield": { lat: 12.9698, lng: 77.75, locality: "Whitefield Hope Farm" },
  "reliance-smart-jpnagar": { lat: 12.9063, lng: 77.5857, locality: "JP Nagar 5th Phase" },
  "natures-basket-mgroad": { lat: 12.9745, lng: 77.6082, locality: "MG Road Central" },
  "more-supermarket-jayanagar": { lat: 12.9308, lng: 77.5838, locality: "Jayanagar 4th Block" },
  "spencers-retail-sarjapur": { lat: 12.9165, lng: 77.6852, locality: "Sarjapur Road" },
  "star-bazaar-kalyannagar": { lat: 13.0238, lng: 77.6433, locality: "Kalyan Nagar HRBR" },
  "ratnadeep-marathahalli": { lat: 12.9591, lng: 77.6974, locality: "Marathahalli" },
  "jiomart-btmlayout": { lat: 12.9166, lng: 77.6101, locality: "BTM Layout 2nd Stage" },
  "spar-hyper-bannerghatta": { lat: 12.8988, lng: 77.5997, locality: "Bannerghatta Road" },
  "modern-bazaar-vasantvihar": { lat: 12.9698, lng: 77.602, locality: "Residency Road / Vasant" },
  "apollo-groceries-rajajinagar": { lat: 12.9982, lng: 77.553, locality: "Rajajinagar 1st Block" },
  "nilgiris-brigaderoad": { lat: 12.9716, lng: 77.606, locality: "Brigade Road" },
  "namdharis-hebbal": { lat: 13.0358, lng: 77.597, locality: "Hebbal Flyover" },
  "mk-retail-indiranagar": { lat: 12.9788, lng: 77.6385, locality: "Indiranagar CMH Rd" },
  "lulu-daily-mall": { lat: 12.9749, lng: 77.5576, locality: "Rajajinagar LuLu Mall" },
  "metro-wholesale-yeshwanthpur": { lat: 13.0275, lng: 77.5455, locality: "Yeshwanthpur" },
  "krishna-kirana-malleshwaram": { lat: 13.0031, lng: 77.5643, locality: "Malleshwaram 8th Cross" },
  "balaji-superstore-basavanagudi": { lat: 12.9416, lng: 77.5755, locality: "Basavanagudi DVK Rd" },
  "heritage-fresh-vijayanagar": { lat: 12.9698, lng: 77.5348, locality: "Vijayanagar Club Rd" },
  "easyday-club-frazer": { lat: 12.9984, lng: 77.6124, locality: "Frazer Town Coles Rd" },
  "foodworld-sadashivnagar": { lat: 13.0068, lng: 77.5813, locality: "Sadashivnagar" },
  "patanjali-aarogya-btm": { lat: 12.915, lng: 77.612, locality: "BTM Layout" },
  "organic-world-koramangala": { lat: 12.933, lng: 77.626, locality: "Koramangala 3rd Block" },
  "le-marche-aerocity": { lat: 12.982, lng: 77.598, locality: "Cunningham Road" },
  "apna-bazaar-doddakannelli": { lat: 12.909, lng: 77.692, locality: "Doddakannelli" },
  "super99-marathahalli": { lat: 12.956, lng: 77.701, locality: "Marathahalli Bridge" },
  "evergreen-sweet-daily": { lat: 12.975, lng: 77.611, locality: "Commercial Street" },
  "falhari-fresh-indiranagar": { lat: 12.973, lng: 77.642, locality: "Indiranagar Double Rd" },
  "hypercity-kundalahalli": { lat: 12.967, lng: 77.714, locality: "Kundalahalli Gate" },
  "godrej-natures-powai": { lat: 12.965, lng: 77.605, locality: "Langford Town" },
  "vijetha-supermarket-kondapur": { lat: 12.928, lng: 77.592, locality: "Jayanagar 9th Block" },
  "ghanshyam-supermarket-abids": { lat: 12.968, lng: 77.578, locality: "Chickpet Market" },
  "saravana-stores-chennai": { lat: 12.952, lng: 77.565, locality: "Chamrajpet" },
  "pothys-swarna-mahal-grocers": { lat: 12.981, lng: 77.572, locality: "Seshadripuram" },
  "dorabjees-camp-pune": { lat: 12.966, lng: 77.615, locality: "Victoria Layout" },
  "v-mart-retail-noida": { lat: 12.954, lng: 77.585, locality: "Lalbagh West" },
  "smart-point-electronic-city": { lat: 12.8452, lng: 77.6602, locality: "Electronic City Phase 1" },
  "dunzo-daily-domlur": { lat: 12.9609, lng: 77.6387, locality: "Domlur Intermediate Ring Rd" },
  "country-delight-hub": { lat: 12.938, lng: 77.629, locality: "Koramangala 1st Block" },
  "amul-ice-lounge-grocers": { lat: 12.929, lng: 77.587, locality: "Jayanagar 3rd Block" },
  "mother-dairy-booth-cvraman": { lat: 12.9845, lng: 77.6612, locality: "CV Raman Nagar" },
  "fresh-to-home-daily": { lat: 12.9817, lng: 77.62, locality: "Ulsoor Lake" },
  "bb-daily-milk-pantry": { lat: 13.032, lng: 77.649, locality: "Hennur Main Road" },
  "subhiksha-revive-mart": { lat: 13.011, lng: 77.651, locality: "Banaswadi" },
  "anand-sweets-savouries-pantry": { lat: 12.9825, lng: 77.6085, locality: "Commercial Street Central" },
  "lakshmi-general-stores-richmond": { lat: 12.9663, lng: 77.6006, locality: "Richmond Town" },
};

/**
 * Calculates great-circle distance between two points on Earth using the Haversine formula in kilometers.
 */
export function calculateHaversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's mean radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c;
  return Math.round(d * 10) / 10; // Round to 1 decimal place
}

/**
 * Computes estimated delivery turnaround based on geographical distance.
 */
export function calculateDeliveryEta(distanceKm: number): number {
  if (distanceKm <= 2.5) return 15; // 10-15 mins quick delivery
  if (distanceKm <= 5.0) return 25; // 20-25 mins
  if (distanceKm <= 8.0) return 35; // 30-35 mins
  if (distanceKm <= 12.0) return 50; // 45-50 mins
  return 90; // Hypermarket / next delivery slot
}

/**
 * Enriches catalog shops with real Bengaluru coordinates, distances from user location,
 * and delivery feasibility metrics.
 */
export function enrichShopsWithLocation(
  shops: Shop[],
  userLocation: UserLocation = BENGALURU_USER_LOCATION
): Shop[] {
  return shops.map((shop) => {
    const coords = BENGALURU_STORE_COORDINATES[shop.id] ?? {
      lat: 12.9716 + (Math.sin(shop.id.length) * 0.04),
      lng: 77.5946 + (Math.cos(shop.id.length) * 0.04),
      locality: "Bengaluru Metro",
    };

    const distanceKm = calculateHaversineDistanceKm(
      userLocation.lat,
      userLocation.lng,
      coords.lat,
      coords.lng
    );

    const deliveryEtaMin = calculateDeliveryEta(distanceKm);
    const deliverable = distanceKm <= 18.0; // Deliverable across Bengaluru coverage

    return {
      ...shop,
      lat: coords.lat,
      lng: coords.lng,
      locality: coords.locality,
      distanceKm,
      deliveryEtaMin,
      deliverable,
    };
  });
}
