import { demoCatalog } from "./demo-data";
import { BENGALURU_USER_LOCATION, enrichShopsWithLocation } from "./location";
import { compareBasket } from "./compare";
import type { Catalog, CompareRequest, Shop, Product } from "./types";
import type { AppLocale } from "../i18n/config";
import enMessages from "../messages/en.json";
import hiMessages from "../messages/hi.json";
import teMessages from "../messages/te.json";
import taMessages from "../messages/ta.json";
import knMessages from "../messages/kn.json";
import mlMessages from "../messages/ml.json";
import bnMessages from "../messages/bn.json";
import mrMessages from "../messages/mr.json";
import esMessages from "../messages/es.json";
import frMessages from "../messages/fr.json";
import deMessages from "../messages/de.json";

const CHATBOT_LOCALE_MESSAGES: Record<AppLocale, typeof enMessages> = {
  en: enMessages,
  hi: hiMessages,
  te: teMessages,
  ta: taMessages,
  kn: knMessages,
  ml: mlMessages,
  bn: bnMessages,
  mr: mrMessages,
  es: esMessages,
  fr: frMessages,
  de: deMessages,
};

function getChatbotCopy(locale: AppLocale) {
  return CHATBOT_LOCALE_MESSAGES[locale]?.chatbot ?? enMessages.chatbot;
}

export interface LiveStoreInsight {
  id: string;
  name: string;
  distanceKm: number;
  deliveryEtaMin: number;
  deliveryFeePaise: number;
  freeDeliveryThreshold?: number;
  locality: string;
  deliverable: boolean;
}

export interface LiveProductOffer {
  shopId: string;
  shopName: string;
  distanceKm: number;
  packageQuantity: number;
  unit: string;
  pricePaise: number;
  priceInr: number;
  unitPricePerKgorL: number;
  inStock: boolean;
}

export interface LiveProductMatch {
  product: Product;
  offers: LiveProductOffer[];
  cheapestOffer: LiveProductOffer | null;
  runnerUpOffer: LiveProductOffer | null;
  inStockStoresCount: number;
}

export interface LiveComparisonSummary {
  items: Array<{ productId: string; productName: string; quantity: number; unit: string }>;
  winnerStore: string;
  winnerDistanceKm: number;
  winnerDeliveryEtaMin: number;
  winnerTotalPaise: number;
  winnerItemsPaise: number;
  winnerDeliveryPaise: number;
  winnerDiscountPaise: number;
  runnerUpStore: string;
  runnerUpTotalPaise: number;
  savingsPaise: number;
}

export interface LiveBotContext {
  location: {
    name: string;
    area: string;
    lat: number;
    lng: number;
    mapUrl: string;
  };
  nearestStores: LiveStoreInsight[];
  matchedProducts: LiveProductMatch[];
  comparison: LiveComparisonSummary | null;
  contextPrompt: string;
  deterministicReply: string;
}

const COMMON_GROCERY_KEYWORDS: Record<string, string[]> = {
  rice: [
    "rice", "sona masoori", "basmati", "chawal", "चावल", "बिయ్యం", "బియ్యం", "அரிசி", "ಅಕ್ಕಿ", "അരി", "চাল", "तांदूळ", "arroz", "riz", "reis",
  ],
  oil: [
    "oil", "sunflower", "mustard", "tel", "cooking oil", "तेल", "నూనె", "எண்ணெய்", "ಎಣ್ಣೆ", "എണ്ണ", "তেল", "aceite", "huile", "öl", "oel",
  ],
  milk: [
    "milk", "doodh", "dairy", "दूध", "పాలు", "பால்", "ಹಾಲು", "പാൽ", "দুধ", "leche", "lait", "milch",
  ],
  "aashirvaad-superior-mp-chakki-atta-1kg": [
    "atta", "aashirvaad", "wheat", "gehu", "flour", "आटा", "గోధుమ", "ఆటా", "கோதுமை", "ಗೋಧಿ", "ಆಟ್ಟಾ", "ഗോതമ്പ്", "আটা", "पीठ", "harina", "farine", "mehl",
  ],
  sugar: [
    "sugar", "cheeni", "shakar", "चीनी", "साखर", "చక్కెర", "சர்க்கரை", "ಸಕ್ಕರೆ", "പഞ്ചസാര", "চিনি", "azucar", "azúcar", "sucre", "zucker",
  ],
  ghee: ["ghee", "घी", "నెయ్యి", "நெய்", "ತುಪ್ಪ", "നെയ്യ്", "ঘি", "तूप"],
  dal: [
    "dal", "toor", "moong", "chana", "urad", "pulses", "दाल", "पప్పు", "పప్పు", "பருப்பு", "ಬೇಳೆ", "പരിപ്പ്", "ডাল", "डाळ", "lentejas", "lentilles", "linsen",
  ],
  tea: [
    "tea", "chai", "चाय", "चहा", "టీ", "தேநீர்", "ಚಹಾ", "ചായ", "চা", "té", "thé", "tee",
  ],
  coffee: ["coffee", "कॉफ़ी", "కాఫీ", "காபி", "ಕಾಫಿ", "കാപ്പി", "কফি", "café", "kaffee"],
  biscuit: ["biscuit", "cookies", "बिस्कुट", "బిస్కెట్లు", "பிஸ்கட்", "ಬಿಸ್ಕತ್ತು", "ബിസ്കറ്റ്", "বিস্কুট", "galletas", "keks"],
  salt: ["salt", "namak", "नमक", "मीठ", "ఉప్పు", "உப்பு", "ಉಪ್ಪು", "ഉപ്പ്", "লবণ", "sal", "sel", "salz"],
  butter: ["butter", "makkhan", "मक्खन", "लोणी", "వెన్న", "வெண்ணெய்", "ಬೆಣ್ಣೆ", "വെണ്ണ", "মাখন", "mantequilla", "beurre"],
  paneer: ["paneer", "cottage cheese", "पनीर", "పనీర్", "பன்னீர்", "ಪನೀರ್", "പനീർ", "পনির"],
  curd: ["curd", "dahi", "yogurt", "दही", "పెరుగు", "தயிர்", "ಮೊಸರು", "തൈര്", "দই", "yogur", "yaourt", "joghurt"],
  bread: ["bread", "ब्रेड", "ब्रेड", "బ్రెడ్", "ரொட்டி", "ಬ್ರೆಡ್", "ബ്രെഡ്", "পাউরুটি", "pan", "pain", "brot"],
};

/**
 * Searches the live grocery catalog for products matching the user's inquiry.
 */
export function searchCatalogForQuery(query: string, catalog: Catalog = demoCatalog): LiveProductMatch[] {
  const normalizedQuery = query.toLowerCase().trim();
  const tokens = normalizedQuery.split(/\s+/).filter((t) => t.length >= 2);

  const matchedProductIds = new Set<string>();

  // 1. Direct keyword mapping
  for (const [productId, keywords] of Object.entries(COMMON_GROCERY_KEYWORDS)) {
    if (keywords.some((k) => normalizedQuery.includes(k))) {
      matchedProductIds.add(productId);
    }
  }

  // 2. Exact or substring match in catalog products
  for (const p of catalog.products) {
    if (matchedProductIds.size >= 5) break;
    const nameLower = p.name.toLowerCase();
    if (normalizedQuery.includes(p.id.toLowerCase()) || normalizedQuery.includes(nameLower)) {
      matchedProductIds.add(p.id);
    } else if (tokens.some((token) => nameLower.includes(token))) {
      matchedProductIds.add(p.id);
    }
  }

  const enrichedShops = enrichShopsWithLocation(catalog.shops, BENGALURU_USER_LOCATION);
  const shopMap = new Map<string, Shop>(enrichedShops.map((s) => [s.id, s]));

  const results: LiveProductMatch[] = [];

  for (const productId of matchedProductIds) {
    const product = catalog.products.find((p) => p.id === productId);
    if (!product) continue;

    const offers = catalog.offers
      .filter((o) => o.productId === productId)
      .map((o) => {
        const shop = shopMap.get(o.shopId);
        const distanceKm = shop?.distanceKm ?? 2.0;
        const unitPricePerKgorL = o.packageQuantity > 0 ? (o.pricePaise / o.packageQuantity) * 1000 : o.pricePaise;
        return {
          shopId: o.shopId,
          shopName: shop?.name ?? o.shopId,
          distanceKm,
          packageQuantity: o.packageQuantity,
          unit: product.unit,
          pricePaise: o.pricePaise,
          priceInr: o.pricePaise / 100,
          unitPricePerKgorL,
          inStock: ("available" in o ? o.available : (o as { in_stock?: boolean }).in_stock) ?? true,
        };
      })
      .sort((a, b) => a.pricePaise - b.pricePaise);

    const inStockOffers = offers.filter((o) => o.inStock);
    const cheapestOffer = inStockOffers[0] ?? offers[0] ?? null;
    const runnerUpOffer = inStockOffers[1] ?? offers[1] ?? null;

    results.push({
      product,
      offers,
      cheapestOffer,
      runnerUpOffer,
      inStockStoresCount: inStockOffers.length,
    });
  }

  return results;
}

/**
 * Gets nearest stores with distance and turnaround times from Bengaluru Central.
 */
export function getNearestStores(catalog: Catalog = demoCatalog, limit = 6): LiveStoreInsight[] {
  const enriched = enrichShopsWithLocation(catalog.shops, BENGALURU_USER_LOCATION);
  return enriched
    .filter((s) => s.distanceKm !== undefined)
    .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999))
    .slice(0, limit)
    .map((s) => ({
      id: s.id,
      name: s.name,
      distanceKm: s.distanceKm ?? 0,
      deliveryEtaMin: s.deliveryEtaMin ?? 15,
      deliveryFeePaise: s.deliveryFeePaise,
      locality: s.name.includes("Richmond")
        ? "Richmond Town (0.9 km)"
        : s.name.includes("Brigade")
        ? "Brigade Road (1.2 km)"
        : s.name.includes("MG Road")
        ? "MG Road (1.5 km)"
        : "Central Bengaluru Hub",
      deliverable: s.deliverable ?? true,
    }));
}

/**
 * Computes deterministic basket comparison for matched products.
 */
export function computeLiveComparison(productIds: string[], catalog: Catalog = demoCatalog): LiveComparisonSummary | null {
  if (productIds.length === 0) return null;

  const validProducts = productIds
    .map((id) => catalog.products.find((p) => p.id === id))
    .filter((p): p is Product => p !== undefined);

  if (validProducts.length === 0) return null;

  const compareReq: CompareRequest = {
    items: validProducts.map((p) => ({
      productId: p.id,
      requiredQuantity: p.unit === "g" ? 2000 : 1000,
    })),
    paymentMethod: "upi",
  };

  try {
    const comparison = compareBasket(compareReq, catalog);
    const winnerPlan = comparison.cheapestPayableNow;
    const runnerUpPlan = comparison.oneShopPlans.find((p) => p.shopIds[0] !== winnerPlan.shopIds[0]);

    const winnerShop = comparison.shops.find((s) => s.id === winnerPlan.shopIds[0]);
    const runnerUpShop = runnerUpPlan ? comparison.shops.find((s) => s.id === runnerUpPlan.shopIds[0]) : null;

    const winnerCharge = winnerPlan.charges[0] ?? {
      itemsPaise: winnerPlan.itemsPaise,
      deliveryPaise: winnerPlan.deliveryPaise,
      instantDiscountPaise: winnerPlan.instantDiscountPaise,
      payableNowPaise: winnerPlan.payableNowPaise,
    };

    const runnerUpTotalPaise = runnerUpPlan?.payableNowPaise ?? winnerPlan.payableNowPaise;

    return {
      items: validProducts.map((p) => ({
        productId: p.id,
        productName: p.name,
        quantity: p.unit === "g" ? 2000 : 1000,
        unit: p.unit,
      })),
      winnerStore: winnerShop?.name ?? winnerPlan.shopIds[0],
      winnerDistanceKm: winnerShop?.distanceKm ?? 0.9,
      winnerDeliveryEtaMin: winnerShop?.deliveryEtaMin ?? 15,
      winnerTotalPaise: winnerPlan.payableNowPaise,
      winnerItemsPaise: winnerCharge.itemsPaise,
      winnerDeliveryPaise: winnerCharge.deliveryPaise,
      winnerDiscountPaise: winnerCharge.instantDiscountPaise,
      runnerUpStore: runnerUpShop?.name ?? (runnerUpPlan ? runnerUpPlan.shopIds[0] : "Other stores"),
      runnerUpTotalPaise,
      savingsPaise: Math.max(0, runnerUpTotalPaise - winnerPlan.payableNowPaise),
    };
  } catch (err) {
    console.warn("Could not compute live comparison for chatbot:", err);
    return null;
  }
}

/**
 * Builds the complete live bot context for a user query.
 */
export async function getLiveBotContext(
  query: string,
  catalog: Catalog = demoCatalog,
  locale: AppLocale = "en",
): Promise<LiveBotContext> {
  const matchedProducts = searchCatalogForQuery(query, catalog);
  const nearestStores = getNearestStores(catalog, 6);

  // If products matched, run comparison
  const matchedIds = matchedProducts.map((m) => m.product.id);
  const comparison = matchedIds.length > 0 ? computeLiveComparison(matchedIds, catalog) : null;

  // Build markdown context for Groq
  const contextLines: string[] = [
    "### SAMPLE CATALOGUE & BENGALURU CENTRAL ILLUSTRATIVE LOCATION",
    `- **User Delivery Location**: ${BENGALURU_USER_LOCATION.name}`,
    `- **Exact Geocoordinates**: (${BENGALURU_USER_LOCATION.lat.toFixed(4)}, ${BENGALURU_USER_LOCATION.lng.toFixed(4)})`,
    `- **Area**: ${BENGALURU_USER_LOCATION.area}`,
    `- **Sample Google Maps Pin**: https://maps.google.com/maps?q=12.9716,77.5946&z=15`,
    `- **Market Coverage**: Illustrative store locations in Bengaluru; no active-delivery verification`,
    "",
    "### SAMPLE MAPPED STORES (NOT VERIFIED DELIVERING):",
  ];

  for (const store of nearestStores) {
    const fee = store.deliveryFeePaise === 0 ? "FREE" : `₹${store.deliveryFeePaise / 100}`;
    contextLines.push(
      `- **${store.name}**: ${store.distanceKm} km away | ~${store.deliveryEtaMin} min ETA | Delivery: ${fee} | Status: ${store.deliverable ? "Demo availability flag" : "Demo unavailable flag"}`
    );
  }

  if (matchedProducts.length > 0) {
    contextLines.push("", "### MATCHED PRODUCTS & SAMPLE STORE PRICES:");
    for (const match of matchedProducts) {
      contextLines.push(`\n**Product**: ${match.product.name} (Unit: ${match.product.unit})`);
      contextLines.push(`- In-Stock Stores: ${match.inStockStoresCount} stores`);
      if (match.cheapestOffer) {
        contextLines.push(
          `- **Lowest Price**: ₹${match.cheapestOffer.priceInr} for ${match.cheapestOffer.packageQuantity}${match.cheapestOffer.unit} at **${match.cheapestOffer.shopName}** (${match.cheapestOffer.distanceKm} km away, ${match.cheapestOffer.inStock ? "IN STOCK" : "OUT OF STOCK"})`
        );
      }
      if (match.runnerUpOffer) {
        contextLines.push(
          `- **Alternative**: ₹${match.runnerUpOffer.priceInr} for ${match.runnerUpOffer.packageQuantity}${match.runnerUpOffer.unit} at **${match.runnerUpOffer.shopName}** (${match.runnerUpOffer.distanceKm} km away)`
        );
      }
      // Top 3 store comparison
      const topOffers = match.offers.slice(0, 4);
      contextLines.push("- **Store Price Comparison**:");
      for (const off of topOffers) {
        contextLines.push(
          `  * ${off.shopName} (${off.distanceKm} km): ₹${off.priceInr} / ${off.packageQuantity}${off.unit} [${off.inStock ? "In Stock" : "Out of Stock"}]`
        );
      }
    }
  }

  if (comparison) {
    contextLines.push("", "### DETERMINISTIC SAMPLE BASKET COMPARISON:");
    contextLines.push(`- **Items Evaluated**: ${comparison.items.map((i) => `${i.productName} (${i.quantity}${i.unit})`).join(", ")}`);
    contextLines.push(`- **Winning Store**: **${comparison.winnerStore}** (${comparison.winnerDistanceKm} km, ~${comparison.winnerDeliveryEtaMin} mins)`);
    contextLines.push(`- **Winner Total Payable**: ₹${(comparison.winnerTotalPaise / 100).toFixed(2)} (Items: ₹${(comparison.winnerItemsPaise / 100).toFixed(2)} + Delivery: ₹${(comparison.winnerDeliveryPaise / 100).toFixed(2)} - Instant Offer: ₹${(comparison.winnerDiscountPaise / 100).toFixed(2)})`);
    contextLines.push(`- **Runner-Up**: ${comparison.runnerUpStore} at ₹${(comparison.runnerUpTotalPaise / 100).toFixed(2)}`);
    contextLines.push(`- **Net Instant Savings**: ₹${(comparison.savingsPaise / 100).toFixed(2)}`);
  }

  const contextPrompt = contextLines.join("\n");

  // Build deterministic fallback reply
  const deterministicReply = generateDeterministicReply(
    query,
    nearestStores,
    matchedProducts,
    comparison,
    locale,
  );

  return {
    location: {
      name: BENGALURU_USER_LOCATION.name,
      area: BENGALURU_USER_LOCATION.area,
      lat: BENGALURU_USER_LOCATION.lat,
      lng: BENGALURU_USER_LOCATION.lng,
      mapUrl: "https://maps.google.com/maps?q=12.9716,77.5946&z=15",
    },
    nearestStores,
    matchedProducts,
    comparison,
    contextPrompt,
    deterministicReply,
  };
}

/**
 * Generates an intelligent, deterministic response based on live data when Groq is offline or fallback is needed.
 */
function generateDeterministicReply(
  query: string,
  nearestStores: LiveStoreInsight[],
  matchedProducts: LiveProductMatch[],
  comparison: LiveComparisonSummary | null,
  locale: AppLocale = "en",
): string {
  const qLower = query.toLowerCase();
  const copy = getChatbotCopy(locale);

  // 1. If asking about location or nearest stores (supports all 11 languages)
  const locationKeywords = [
    "location", "where", "near", "area", "address",
    "कहाँ", "स्थान", "पास", "లోకేషన్", "ఎక్కడ", "దగ్గర", "எங்கே", "அருகில்",
    "ಎಲ್ಲಿ", "ಹತ್ತಿರ", "എവിടെ", "അടുത്ത്", "কোথায়", "কাছে", "कुठे", "जवळ",
    "ubicacion", "ubicación", "donde", "dónde", "adresse", "proche", "standort", "wo",
  ];
  if (locationKeywords.some((kw) => qLower.includes(kw))) {
    const storeList = nearestStores
      .slice(0, 4)
      .map((s) => `• **${s.name}**: ${s.distanceKm} km (~${s.deliveryEtaMin} min, ${s.deliveryFeePaise === 0 ? "FREE" : `₹${s.deliveryFeePaise / 100}`})`)
      .join("\n");

    return `${copy.detLocationTitle}
• **Bengaluru Central (UB City / MG Road)** — 12.9716° N, 77.5946° E
• [Google Maps](https://maps.google.com/maps?q=12.9716,77.5946&z=15)

${storeList}`;
  }

  // 2. If specific products were matched
  if (matchedProducts.length > 0) {
    const productSections = matchedProducts.map((m) => {
      const topOffers = m.offers.slice(0, 3).map(
        (o) => `  - **${o.shopName}**: ₹${o.priceInr} / ${o.packageQuantity}${o.unit} (${o.distanceKm} km, ${o.inStock ? copy.detInStock : copy.detOutOfStock})`
      ).join("\n");

      return `🛒 **${m.product.name}** (\`${m.product.id}\`):
• ₹${m.cheapestOffer?.priceInr ?? 0} — **${m.cheapestOffer?.shopName ?? "N/A"}** (${m.inStockStoresCount} stores)
${topOffers}`;
    }).join("\n\n");

    let compText = "";
    if (comparison && comparison.savingsPaise > 0) {
      compText = `\n\n${copy.detCompareTitle} **${comparison.winnerStore}** — **₹${(comparison.winnerTotalPaise / 100).toFixed(0)}** (−₹${(comparison.savingsPaise / 100).toFixed(0)} vs ${comparison.runnerUpStore})`;
    }

    return `${copy.detPriceTitle}\n\n${productSections}${compText}`;
  }

  // 3. If comparison or best price in general
  if (comparison) {
    return `${copy.detCompareTitle} **${comparison.winnerStore}**
• ${comparison.winnerDistanceKm} km (~${comparison.winnerDeliveryEtaMin} min)
• **₹${(comparison.winnerTotalPaise / 100).toFixed(0)}** (Items: ₹${(comparison.winnerItemsPaise / 100).toFixed(0)}, Delivery: ₹${(comparison.winnerDeliveryPaise / 100).toFixed(0)})
• ${comparison.runnerUpStore}: ₹${(comparison.runnerUpTotalPaise / 100).toFixed(0)} (Savings: ₹${(comparison.savingsPaise / 100).toFixed(0)})`;
  }

  // 4. Default helpful guide with live stats
  return `${copy.detIntro}
• Zepto Richmond Town (0.9 km), Nilgiris Brigade Road (1.2 km), Blinkit 1 MG Road (1.5 km)
• ${copy.suggestion2}
• ${copy.suggestion3}`;
}
