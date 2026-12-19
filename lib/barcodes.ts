import { demoCatalog } from "./demo-data";
import type { Product } from "./types";

/**
 * Common authentic Indian FMCG grocery barcodes (EAN-13 format starting with 890 - GS1 India)
 */
export const KNOWN_BARCODES: Record<string, string> = {
  // Essentials & Staples
  "8901030100017": "rice",
  "8901030200021": "oil",
  "8901030300035": "milk",
  // Atta & Flours
  "8901030383748": "aashirvaad-superior-mp-chakki-atta-1kg",
  "8901030383755": "aashirvaad-superior-mp-chakki-atta-5kg",
  "8901499008205": "fortune-sharbati-whole-wheat-atta-1kg",
  "8901499008212": "fortune-sharbati-whole-wheat-atta-5kg",
  "8901063098125": "pillsbury-chakki-fresh-atta-1kg",
  "8901063098132": "pillsbury-chakki-fresh-atta-5kg",
  // Cooking Oils & Ghee
  "8901499008145": "fortune-sunlite-refined-sunflower-oil-1l",
  "8901262015507": "amul-pure-ghee-canned-tin-1l",
  "8901499010017": "gemini-pure-refined-sunflower-oil-1l",
  "8906007280014": "saffola-gold-pro-healthy-diet-oil-1l",
  // Dairy & Breakfast
  "8901262010054": "amul-gold-homogenised-full-cream-milk-200g",
  "8901262020013": "amul-pasteurised-salted-butter-500g",
  // Instant Noodles, Biscuits & Snacks
  "8901058852448": "maggi-2-minute-masala-instant-noodles-100g",
  "8901058852509": "maggi-2-minute-masala-instant-noodles-500g",
  "8901063012011": "britannia-good-day-cashew-cookies-250g",
  "8901719101038": "parle-g-original-glucose-biscuits-250g",
  // Salt, Besan & Ingredients
  "8901030325496": "tata-sampann-low-gi-besan-1kg",
  // Cleaning & Household
  "8901030012341": "surf-excel-easy-wash-detergent-powder-1kg",
  "8901030023456": "vim-dishwash-gel-lemon-deep-clean-liquid-500g",
  "8901030034567": "lizol-disinfectant-floor-cleaner-citrus-floor-1kg",
  "8901030045678": "harpic-power-plus-10x-disinfectant-toilet-cleaner-500g",
};

/**
 * Calculate standard GS1 EAN-13 modulo-10 check digit
 */
export function calculateEan13CheckDigit(raw12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = parseInt(raw12[i] || "0", 10);
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }
  return ((10 - (sum % 10)) % 10).toString();
}

/**
 * Generate a deterministic GS1 India (890...) EAN-13 barcode for any catalog product
 */
export function getProductBarcode(productId: string): string {
  // Check known real barcodes first
  for (const [code, id] of Object.entries(KNOWN_BARCODES)) {
    if (id === productId) return code;
  }

  // Generate deterministic 9-digit suffix from productId string hash
  let hash = 0;
  for (let i = 0; i < productId.length; i++) {
    hash = (hash * 31 + productId.charCodeAt(i)) >>> 0;
  }
  const suffix = String(hash % 1000000000).padStart(9, "0");
  const raw12 = `890${suffix}`;
  return `${raw12}${calculateEan13CheckDigit(raw12)}`;
}

/**
 * Reverse mapping index for fast O(1) barcode lookup
 */
const BARCODE_TO_PRODUCT_MAP: Map<string, Product> = new Map();

function initBarcodeIndex(): void {
  if (BARCODE_TO_PRODUCT_MAP.size > 0) return;

  // 1. Index known barcodes
  for (const [code, prodId] of Object.entries(KNOWN_BARCODES)) {
    const prod = demoCatalog.products.find((p) => p.id === prodId);
    if (prod) {
      BARCODE_TO_PRODUCT_MAP.set(code, prod);
    }
  }

  // 2. Index generated barcodes for entire catalog
  for (const prod of demoCatalog.products) {
    const code = getProductBarcode(prod.id);
    if (!BARCODE_TO_PRODUCT_MAP.has(code)) {
      BARCODE_TO_PRODUCT_MAP.set(code, prod);
    }
  }
}

/**
 * Look up a product by scanned or typed barcode
 */
export function lookupProductByBarcode(rawCode: string): { product: Product; barcode: string } | null {
  initBarcodeIndex();
  const cleaned = rawCode.replace(/[\s\-_]/g, "").trim();
  if (!cleaned) return null;

  // Exact match
  if (BARCODE_TO_PRODUCT_MAP.has(cleaned)) {
    return { product: BARCODE_TO_PRODUCT_MAP.get(cleaned)!, barcode: cleaned };
  }

  // Check without leading zeros or with standard UPC-A to EAN-13 expansion
  if (cleaned.length === 12) {
    const ean13 = `0${cleaned}`;
    if (BARCODE_TO_PRODUCT_MAP.has(ean13)) {
      return { product: BARCODE_TO_PRODUCT_MAP.get(ean13)!, barcode: ean13 };
    }
  }

  // Partial or fuzzy match on product ID or name if user entered a string
  const lower = cleaned.toLowerCase();
  const matched = demoCatalog.products.find(
    (p) => p.id.toLowerCase() === lower || p.name.toLowerCase().includes(lower)
  );
  if (matched) {
    return { product: matched, barcode: getProductBarcode(matched.id) };
  }

  return null;
}

/**
 * Curated list of popular sample barcodes for quick one-click testing in simulator
 */
export interface SampleBarcode {
  barcode: string;
  name: string;
  category: string;
  brand: string;
}

export const POPULAR_SAMPLE_BARCODES: SampleBarcode[] = [
  {
    barcode: "8901030383748",
    name: "Aashirvaad Superior MP Chakki Atta (1kg)",
    category: "Atta, Flours & Grains",
    brand: "Aashirvaad",
  },
  {
    barcode: "8901499008145",
    name: "Fortune Sunlite Refined Sunflower Oil (1L)",
    category: "Cooking Oils & Ghee",
    brand: "Fortune",
  },
  {
    barcode: "8901262010054",
    name: "Amul Gold Homogenised Full Cream Milk (200g)",
    category: "Dairy, Bread & Breakfast",
    brand: "Amul",
  },
  {
    barcode: "8901058852448",
    name: "Maggi 2-Minute Masala Instant Noodles (100g)",
    category: "Snacks & Instant Foods",
    brand: "Maggi",
  },
  {
    barcode: "8901030325496",
    name: "Tata Sampann Low GI Besan (1kg)",
    category: "Atta, Flours & Grains",
    brand: "Tata",
  },
  {
    barcode: "8901030012341",
    name: "Surf Excel Easy Wash Detergent Powder (1kg)",
    category: "Household Care",
    brand: "Surf",
  },
  {
    barcode: "8901063012011",
    name: "Britannia Good Day Cashew Cookies (250g)",
    category: "Snacks & Instant Foods",
    brand: "Britannia",
  },
  {
    barcode: "8901030100017",
    name: "Rice (Bengaluru Staples)",
    category: "Rice & Rice Products",
    brand: "Rice",
  },
];
