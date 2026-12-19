import { demoCatalog } from "./demo-data";
import type { BasketRequestItem, PaymentMethod } from "./types";

export type SaveBasketInput = {
  name: string;
  items: BasketRequestItem[];
  paymentMethod: PaymentMethod;
  upiOfferEligible: boolean;
  budgetPaise: number | null;
};

export type SavedBasket = SaveBasketInput & {
  id: string;
  createdAt: string;
};

export function parseSaveBasket(value: unknown): SaveBasketInput {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Enter a basket to save.");
  const input = value as Record<string, unknown>;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) throw new Error("Name your basket using 1–80 characters.");
  if (!["upi", "card", "cash"].includes(String(input.paymentMethod)))
    throw new Error("Choose a valid payment method.");
  if (typeof input.upiOfferEligible !== "boolean")
    throw new Error("Choose whether the demo UPI offer is eligible.");
  const budget = input.budgetPaise;
  if (budget !== null && (!Number.isSafeInteger(budget) || Number(budget) < 0))
    throw new Error("Budget must be a nonnegative number of paise or null.");
  if (!Array.isArray(input.items) || !input.items.length)
    throw new Error("Add at least one item before saving.");
  const products = new Set(demoCatalog.products.map((p) => p.id));
  const seen = new Set<string>();
  const items: BasketRequestItem[] = [];
  for (const item of input.items) {
    if (typeof item !== "object" || item === null || Array.isArray(item))
      throw new Error("Basket items must include a product and quantity.");
    const productId = (item as Record<string, unknown>).productId;
    const quantity = (item as Record<string, unknown>).requiredQuantity;
    if (typeof productId !== "string" || !products.has(productId) || seen.has(productId))
      throw new Error("Choose each supported product only once.");
    if (!Number.isSafeInteger(quantity) || Number(quantity) <= 0)
      throw new Error("Quantities must be positive whole g or ml values.");
    seen.add(productId);
    items.push({ productId, requiredQuantity: Number(quantity) });
  }
  return {
    name,
    items,
    paymentMethod: input.paymentMethod as PaymentMethod,
    upiOfferEligible: input.upiOfferEligible,
    budgetPaise: budget as number | null,
  };
}

export function reopenBasketUrl(basket: SaveBasketInput) {
  const params = new URLSearchParams({
    items: basket.items.map((item) => item.productId).join(","),
    payment: basket.paymentMethod,
    eligible: basket.upiOfferEligible ? "on" : "off",
    budget: basket.budgetPaise === null ? "" : String(basket.budgetPaise / 100),
  });
  for (const item of basket.items) params.set(item.productId, String(item.requiredQuantity));
  return `/compare?${params.toString()}`;
}

export function normalizeBasketRow(row: {
  id: string;
  name: string;
  payment_method: PaymentMethod;
  upi_offer_eligible: boolean;
  budget_paise: number | null;
  created_at: string;
  basket_items: { product_id: string; required_quantity: number }[];
}): SavedBasket {
  return {
    id: row.id,
    name: row.name,
    paymentMethod: row.payment_method,
    upiOfferEligible: row.upi_offer_eligible,
    budgetPaise: row.budget_paise,
    createdAt: row.created_at,
    items: row.basket_items.map((item) => ({
      productId: item.product_id,
      requiredQuantity: item.required_quantity,
    })),
  };
}
