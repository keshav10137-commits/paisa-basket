import { demoCatalog } from "./demo-data";
import type { Catalog, CompareResponse, Offer, Shop } from "./types";

export const PILOT_SHOP_ID = "pilot-local";

export type PilotShopRow = { id: string; name: string; delivery_fee_paise: number };
export type PilotOfferRow = {
  id: string;
  shop_id: string;
  product_id: string;
  package_quantity: number;
  price_paise: number;
  in_stock: boolean;
  price_source: "demo_seed" | "merchant";
  observed_at: string;
};

export type PilotCatalog = {
  catalog: Catalog;
  priceSource: CompareResponse["priceSource"];
  pilotPriceSources: NonNullable<CompareResponse["pilotPriceSources"]>;
  pilotShopUpdatedAt: string | null;
};

export function mergePilotCatalog(shops: PilotShopRow[], offers: PilotOfferRow[]): PilotCatalog {
  const productIds = new Set(demoCatalog.products.map((product) => product.id));
  const pilotShops: Shop[] = shops.map((shop) => {
    if (!shop.id || !shop.name || !Number.isSafeInteger(shop.delivery_fee_paise) || shop.delivery_fee_paise < 0)
      throw new Error("Invalid pilot shop row.");
    return { id: shop.id, name: shop.name, deliveryFeePaise: shop.delivery_fee_paise };
  });
  const shopIds = new Set(pilotShops.map((shop) => shop.id));
  const pilotOffers: Offer[] = offers.map((offer) => {
    if (!shopIds.has(offer.shop_id) || !productIds.has(offer.product_id) ||
      !Number.isSafeInteger(offer.package_quantity) || offer.package_quantity <= 0 ||
      !Number.isSafeInteger(offer.price_paise) || offer.price_paise <= 0 ||
      typeof offer.in_stock !== "boolean" ||
      !["demo_seed", "merchant"].includes(offer.price_source) ||
      !Number.isFinite(Date.parse(offer.observed_at)))
      throw new Error("Invalid pilot offer row.");
    return {
      id: offer.id, shopId: offer.shop_id, productId: offer.product_id,
      packageQuantity: offer.package_quantity, pricePaise: offer.price_paise,
      available: offer.in_stock,
    };
  });
  const merchantTimes = offers.filter((offer) => offer.price_source === "merchant")
    .map((offer) => offer.observed_at).sort();
  const seenShopIds = new Set<string>();
  const uniquePilotShops: Shop[] = [];
  for (const shop of pilotShops) {
    if (!seenShopIds.has(shop.id)) {
      seenShopIds.add(shop.id);
      uniquePilotShops.push(shop);
    }
  }
  const mergedShops = [
    ...demoCatalog.shops.filter((shop) => !seenShopIds.has(shop.id)),
    ...uniquePilotShops,
  ];

  const seenOfferIds = new Set<string>();
  const uniquePilotOffers: Offer[] = [];
  for (const offer of pilotOffers) {
    if (!seenOfferIds.has(offer.id)) {
      seenOfferIds.add(offer.id);
      uniquePilotOffers.push(offer);
    }
  }
  const mergedOffers = [
    ...demoCatalog.offers.filter((offer) => !seenOfferIds.has(offer.id)),
    ...uniquePilotOffers,
  ];

  return {
    catalog: {
      products: demoCatalog.products,
      shops: mergedShops,
      offers: mergedOffers,
      discounts: demoCatalog.discounts,
    },
    priceSource: merchantTimes.length ? "merchant-and-demo" : "sample-unverified",
    pilotPriceSources: offers.map((offer) => ({
      offerId: offer.id, source: offer.price_source, observedAt: offer.observed_at,
    })),
    pilotShopUpdatedAt: merchantTimes.at(-1) ?? null,
  };
}
