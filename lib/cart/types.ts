import type { PaymentMethod, Shop } from "../types";

export class CartError extends Error {
  constructor(
    public readonly code:
      | "INVALID_REQUEST"
      | "OFFER_NOT_FOUND"
      | "OUT_OF_STOCK"
      | "SINGLE_RETAILER_CONFLICT"
      | "UNKNOWN_RETAILER"
      | "CART_EMPTY"
      | "CART_VALIDATION_FAILED",
    message: string,
    public readonly status: number = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CartError";
  }
}

export interface CartItemInput {
  productId: string;
  offerId: string;
  productName: string;
  unit: "g" | "ml" | "pcs";
  packageQuantity: number;
  quantity: number;
  savedUnitPricePaise: number;
  imageUrl?: string | null;
}

export type CartItemAvailability = "available" | "out_of_stock" | "expired";

export interface ValidatedCartItem {
  productId: string;
  offerId: string;
  productName: string;
  category?: string;
  unit: "g" | "ml" | "pcs";
  packageQuantity: number;
  quantity: number;
  savedUnitPricePaise: number;
  currentUnitPricePaise: number;
  lineTotalPaise: number;
  priceChanged: boolean;
  available: boolean;
  availabilityStatus: CartItemAvailability;
  issue: string | null;
  imageUrl: string;
}

export interface CartValidationSummary {
  cartId: string | null;
  retailerId: string | null;
  retailerName: string | null;
  shop: Shop | null;
  paymentMethod: PaymentMethod;
  upiOfferEligible: boolean;
  items: ValidatedCartItem[];
  itemCount: number;
  totalUnits: number;
  subtotalPaise: number;
  discountPaise: number;
  appliedDiscountId: string | null;
  discountDescription: string | null;
  deliveryFeePaise: number;
  finalTotalPaise: number;
  minimumOrderPaise: number;
  minimumOrderMet: boolean;
  minimumOrderShortfallPaise: number;
  hasPriceChanges: boolean;
  hasUnavailableItems: boolean;
  canCheckout: boolean;
  warnings: string[];
  validatedAt: string;
}
