export type Unit = "g" | "ml";
export type PaymentMethod = "upi" | "card" | "cash";
export type DiscountKind = "instant" | "cashback";
export type Paise = number;

export type BasketRequestItem = { productId: string; requiredQuantity: number };
export type CompareRequest = { items: BasketRequestItem[]; paymentMethod: PaymentMethod };
export type Product = { id: string; name: string; unit: Unit; category?: string };
export type UserLocation = {
  name: string;
  area: string;
  lat: number;
  lng: number;
  embedMapUrl: string;
};

export type Shop = {
  id: string;
  name: string;
  deliveryFeePaise: Paise;
  address?: string;
  gstin?: string;
  phone?: string;
  fssai?: string;
  lat?: number;
  lng?: number;
  locality?: string;
  distanceKm?: number;
  deliveryEtaMin?: number;
  deliverable?: boolean;
};
export type Offer = {
  id: string; shopId: string; productId: string;
  packageQuantity: number; pricePaise: Paise; available: boolean;
};
export type Discount = {
  id: string; shopId: string; kind: DiscountKind; paymentMethod: PaymentMethod;
  minimumItemsPaise: Paise; amountPaise: Paise;
  startsAt?: string; expiresAt?: string; // trusted source timestamps; exclusive expiry
};
export type PlanLine = {
  productId: string; shopId: string; offerId: string; packageCount: number;
  purchasedQuantity: number; requiredQuantity: number; surplusQuantity: number;
  lineTotalPaise: Paise;
};
export type ShopCharge = {
  shopId: string; itemsPaise: Paise; deliveryPaise: Paise;
  instantDiscountPaise: Paise; payableNowPaise: Paise;
  futureCashbackPaise: Paise;
  appliedInstantDiscountId: string | null;
};
export type ComparisonPlan = {
  id: string; shopIds: string[]; lines: PlanLine[]; charges: ShopCharge[];
  itemsPaise: Paise; deliveryPaise: Paise; instantDiscountPaise: Paise;
  payableNowPaise: Paise; futureCashbackPaise: Paise;
  warnings: string[];
};
export type CompareResponse = {
  currency: "INR";
  priceSource: "sample-unverified" | "merchant-and-demo";
  location?: UserLocation;
  products: Product[]; shops: Shop[]; offers: Offer[];
  cheapestPayableNow: ComparisonPlan;
  cheapestOneShop: ComparisonPlan | null;
  oneShopPlans: ComparisonPlan[];
  warnings: string[];
  explanation: string | null;
  pilotPriceSources?: { offerId: string; source: "demo_seed" | "merchant"; observedAt: string }[];
  pilotShopUpdatedAt?: string | null;
};
export type Catalog = {
  products: Product[]; shops: Shop[]; offers: Offer[]; discounts: Discount[];
};
