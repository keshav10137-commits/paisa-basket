import { demoCatalog } from "../demo-data";
import type { Catalog, Discount, Offer, PaymentMethod, Product, Shop } from "../types";
import type {
  NormalizedRetailerProduct,
  RetailerComparisonOffer,
  RetailerProductComparison,
  RetailerUnit,
} from "./types";

const KNOWN_BRANDS = [
  "aashirvaad",
  "fortune",
  "tata sampann",
  "tata",
  "amul",
  "mother dairy",
  "nandini",
  "britannia",
  "maggi",
  "pillsbury",
  "daawat",
  "india gate",
  "surf excel",
  "vim",
  "lizol",
  "harpic",
  "saffola",
  "sundrop",
  "parle",
  "sunfeast",
  "nestle",
  "bru",
  "nescafe",
  "red label",
  "taj mahal",
  "dabur",
  "patanjali",
  "mtr",
  "haldiram",
  "lays",
  "kurkure",
  "kissan",
  "dettol",
  "dove",
  "lifebuoy",
  "colgate",
  "pepsodent",
];

/**
 * Parses a weight/volume/pack string such as "5 kg", "500g", "1.5 L", or "2 x 500 g"
 * into normalized base units ("g", "ml", or "pcs").
 */
export function parsePackQuantity(text: string): { quantity: number; unit: RetailerUnit; label: string } {
  const cleaned = text.toLowerCase();

  // Multi-pack like "2 x 500 g" or "2x1L"
  const multiMatch = cleaned.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(kg|g|gm|gms|l|ltr|litre|litres|ml|pcs|pc|pack|units?)\b/i);
  if (multiMatch) {
    const count = Number(multiMatch[1]);
    const amount = Number(multiMatch[2]);
    const rawUnit = multiMatch[3].toLowerCase();
    const converted = convertUnit(count * amount, rawUnit);
    if (converted) return { ...converted, label: multiMatch[0] };
  }

  // Single pack like "5 kg", "500 g", "1L", "250 ml"
  const singleMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|g|gm|gms|grams?|l|ltr|ltrs|litre|litres|ml|pcs|pc|pieces?|pack)\b/i);
  if (singleMatch) {
    const amount = Number(singleMatch[1]);
    const rawUnit = singleMatch[2].toLowerCase();
    const converted = convertUnit(amount, rawUnit);
    if (converted) return { ...converted, label: singleMatch[0] };
  }

  return { quantity: 1, unit: "pcs", label: "1 pack" };
}

function convertUnit(amount: number, rawUnit: string): { quantity: number; unit: RetailerUnit } | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (rawUnit === "kg" || rawUnit === "kgs") {
    return { quantity: Math.round(amount * 1000), unit: "g" };
  }
  if (rawUnit === "g" || rawUnit === "gm" || rawUnit === "gms" || rawUnit.startsWith("gram")) {
    return { quantity: Math.round(amount), unit: "g" };
  }
  if (rawUnit === "l" || rawUnit === "ltr" || rawUnit === "ltrs" || rawUnit.startsWith("litre")) {
    return { quantity: Math.round(amount * 1000), unit: "ml" };
  }
  if (rawUnit === "ml") {
    return { quantity: Math.round(amount), unit: "ml" };
  }
  return { quantity: Math.max(1, Math.round(amount)), unit: "pcs" };
}

export function extractBrand(name: string, explicitBrand?: string | null): string {
  if (explicitBrand && explicitBrand.trim()) return explicitBrand.trim();
  const lower = name.toLowerCase();
  for (const brand of KNOWN_BRANDS) {
    if (lower.includes(brand)) {
      return brand
        .split(" ")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
    }
  }
  const firstWord = name.trim().split(/\s+/)[0];
  return firstWord || "Generic";
}

export function computeUnitPricePaise(totalPricePaise: number, quantity: number, unit: RetailerUnit): number {
  if (totalPricePaise <= 0 || quantity <= 0) return 0;
  if (unit === "g" || unit === "ml") {
    return Math.round((totalPricePaise * 1000) / quantity);
  }
  return Math.round(totalPricePaise / quantity);
}

/**
 * Converts rupees (e.g. 295 or "₹295.50") or integer paise into integer paise.
 */
export function toPaise(value: unknown, assumePaise = false): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value < 0) return 0;
    return assumePaise ? Math.round(value) : Math.round(value * 100);
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[₹,\s]/g, "").trim();
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0) return 0;
    return assumePaise ? Math.round(num) : Math.round(num * 100);
  }
  return 0;
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 1 && !/^\d+(g|kg|ml|l)$/.test(token));
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Matches a normalized live Zepto product against existing PaisaBasket catalog products
 * by brand, pack quantity, unit, and variant tokens.
 */
export function matchCatalogProduct(
  target: NormalizedRetailerProduct,
  catalog: Catalog = demoCatalog,
): { product: Product; confidence: "exact" | "variant" | "brand_category" } | null {
  const targetTokens = tokenize(target.productName);
  const targetBrand = target.brand.toLowerCase();

  let best: { product: Product; score: number; confidence: "exact" | "variant" | "brand_category" } | null = null;

  for (const product of catalog.products) {
    if (target.unit !== "pcs" && product.unit !== target.unit) continue;

    const prodTokens = tokenize(product.name);
    const sim = jaccardSimilarity(targetTokens, prodTokens);
    const prodLower = product.name.toLowerCase();
    const sameBrand = targetBrand !== "generic" && prodLower.includes(targetBrand);
    const parsedCatalogPack = parsePackQuantity(product.name);
    const sameQty =
      target.unit !== "pcs" &&
      parsedCatalogPack.unit === target.unit &&
      parsedCatalogPack.quantity === target.quantity;

    let score = sim;
    if (sameBrand) score += 0.25;
    if (sameQty) score += 0.35;

    if (score < 0.45) continue;

    const confidence: "exact" | "variant" | "brand_category" =
      sameBrand && sameQty && sim >= 0.45
        ? "exact"
        : sim >= 0.45
          ? "variant"
          : "brand_category";

    if (!best || score > best.score) {
      best = { product, score, confidence };
    }
  }

  return best ? { product: best.product, confidence: best.confidence } : null;
}

function findShopOfferForProduct(
  shop: Shop,
  product: Product,
  offers: Offer[],
  targetQty: number,
): Offer | null {
  const candidates = offers.filter((o) => o.shopId === shop.id && o.productId === product.id && o.available);
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const aExact = a.packageQuantity === targetQty ? 0 : 1;
    const bExact = b.packageQuantity === targetQty ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    const aTotal = Math.ceil(targetQty / a.packageQuantity) * a.pricePaise;
    const bTotal = Math.ceil(targetQty / b.packageQuantity) * b.pricePaise;
    return aTotal - bTotal;
  });
  return candidates[0];
}

function summarizeDiscounts(
  discounts: Discount[],
  shopId: string,
  paymentMethod: PaymentMethod,
  itemsPaise: number,
) {
  const eligibleInstant = discounts
    .filter((d) => d.shopId === shopId && d.kind === "instant" && d.paymentMethod === paymentMethod)
    .sort((a, b) => b.amountPaise - a.amountPaise);

  const unconditional = eligibleInstant.find((d) => d.minimumItemsPaise <= itemsPaise);
  const conditional = eligibleInstant.find((d) => d.minimumItemsPaise > itemsPaise);

  return {
    unconditionalDiscountPaise: unconditional ? Math.min(unconditional.amountPaise, itemsPaise) : 0,
    conditionalDiscountPaise: conditional ? conditional.amountPaise : 0,
    conditionalDiscountRule: conditional
      ? `Requires ${paymentMethod.toUpperCase()} and minimum store subtotal of ₹${(conditional.minimumItemsPaise / 100).toFixed(0)}`
      : null,
  };
}

/**
 * Compares a live Zepto product against existing PaisaBasket connected/catalog retailers
 * for the same product, brand, quantity, unit price, delivery fee, platform fee, and conditional discounts.
 */
export function compareRetailerProduct(
  target: NormalizedRetailerProduct,
  options: {
    catalog?: Catalog;
    paymentMethod?: PaymentMethod;
    zeptoDeliveryFeePaise?: number;
    zeptoPlatformFeePaise?: number;
    zeptoMinimumOrderPaise?: number | null;
  } = {},
): RetailerProductComparison {
  const catalog = options.catalog ?? demoCatalog;
  const paymentMethod = options.paymentMethod ?? "upi";
  const zeptoDelivery = options.zeptoDeliveryFeePaise ?? 0;
  const zeptoPlatform = options.zeptoPlatformFeePaise ?? 0;

  const offers: RetailerComparisonOffer[] = [
    {
      retailer: `${target.retailerName} (Live MCP)`,
      retailerType: "live_mcp",
      productName: target.productName,
      brand: target.brand,
      quantity: target.quantity,
      unit: target.unit,
      packCount: 1,
      itemPricePaise: target.totalPricePaise,
      unitPricePerKgOrLPaise: target.unitPricePaise,
      deliveryFeePaise: zeptoDelivery,
      platformFeePaise: zeptoPlatform,
      unconditionalDiscountPaise: 0,
      conditionalDiscountPaise: 0,
      conditionalDiscountRule: null,
      minimumOrderPaise: options.zeptoMinimumOrderPaise ?? null,
      totalPayableNowPaise: target.totalPricePaise + zeptoDelivery + zeptoPlatform,
      available: target.available,
      priceStatus: target.priceStatus,
      lastVerifiedAt: target.lastVerifiedAt,
      matchConfidence: "exact",
    },
  ];

  const warnings: string[] = [];
  if (zeptoDelivery === 0 && zeptoPlatform === 0) {
    warnings.push(
      "Zepto live search prices reflect single-item shelf pricing before checkout-level delivery or handling fees; review your Zepto cart before placing an order.",
    );
  }

  const matched = matchCatalogProduct(target, catalog);
  if (matched) {
    const targetQty = target.unit === "pcs" ? 1000 : target.quantity;
    for (const shop of catalog.shops) {
      const offer = findShopOfferForProduct(shop, matched.product, catalog.offers, targetQty);
      if (!offer) continue;

      const packCount = target.unit === "pcs" ? 1 : Math.max(1, Math.ceil(targetQty / offer.packageQuantity));
      const purchasedQuantity = packCount * offer.packageQuantity;
      const itemPricePaise = packCount * offer.pricePaise;
      const discountInfo = summarizeDiscounts(catalog.discounts, shop.id, paymentMethod, itemPricePaise);

      offers.push({
        retailer: shop.name,
        retailerType: "existing_catalog",
        productName: matched.product.name,
        brand: extractBrand(matched.product.name),
        quantity: purchasedQuantity,
        unit: matched.product.unit,
        packCount,
        itemPricePaise,
        unitPricePerKgOrLPaise: computeUnitPricePaise(offer.pricePaise, offer.packageQuantity, matched.product.unit),
        deliveryFeePaise: shop.deliveryFeePaise,
        platformFeePaise: 0,
        unconditionalDiscountPaise: discountInfo.unconditionalDiscountPaise,
        conditionalDiscountPaise: discountInfo.conditionalDiscountPaise,
        conditionalDiscountRule: discountInfo.conditionalDiscountRule,
        minimumOrderPaise: null,
        totalPayableNowPaise: Math.max(
          0,
          itemPricePaise + shop.deliveryFeePaise - discountInfo.unconditionalDiscountPaise,
        ),
        available: offer.available,
        priceStatus: "cached",
        lastVerifiedAt: target.lastVerifiedAt,
        matchConfidence: matched.confidence,
      });
    }
    warnings.push(
      "Existing PaisaBasket store prices are sample/cached reference prices, while Zepto MCP results reflect your live authenticated Zepto session.",
    );
  } else {
    warnings.push("No exact brand + pack match found in the existing PaisaBasket demo catalog; showing live Zepto offer only.");
  }

  const sorted = [...offers].sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    return a.totalPayableNowPaise - b.totalPayableNowPaise;
  });

  return {
    targetProduct: target,
    offers: sorted,
    cheapestAvailable: sorted.find((o) => o.available) ?? null,
    warnings,
  };
}
