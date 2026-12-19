export type RetailerId = "zepto" | "swiggy_instamart" | (string & {});

export type RetailerPriceStatus = "live" | "cached" | "unavailable" | "unverified";

export type RetailerUnit = "g" | "ml" | "pcs";

export interface RetailerToolDescriptor {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface NormalizedRetailerProduct {
  productId: string;
  retailerProductId: string;
  productName: string;
  brand: string;
  category: string;
  quantity: number;
  unit: RetailerUnit;
  unitPricePaise: number;
  totalPricePaise: number;
  mrpPaise?: number | null;
  retailer: RetailerId;
  retailerName: string;
  imageUrl: string | null;
  available: boolean;
  stockCount?: number | null;
  priceStatus: RetailerPriceStatus;
  lastVerifiedAt: string;
  deliveryEtaText?: string | null;
  variantLabel?: string | null;
  rawMetadata?: Record<string, unknown>;
}

export interface RetailerSearchParams {
  query: string;
  category?: string;
  location?: string;
  page?: number;
  limit?: number;
}

export interface RetailerSearchResult {
  retailer: RetailerId;
  query: string;
  products: NormalizedRetailerProduct[];
  page: number;
  hasMore: boolean;
  verifiedAt: string;
  source: "live_mcp" | "cached";
  locationApplied?: string | null;
  warnings: string[];
}

export interface RetailerCartItem {
  retailerProductId: string;
  cartItemId?: string;
  productName: string;
  brand?: string;
  quantity: number;
  packQuantity?: number;
  unit?: RetailerUnit;
  unitPricePaise: number;
  lineTotalPaise: number;
  available: boolean;
  imageUrl?: string | null;
}

export interface RetailerFeeLine {
  label: string;
  amountPaise: number;
  kind: "delivery" | "platform" | "handling" | "discount" | "other";
  conditional?: boolean;
  conditionText?: string;
}

export interface RetailerCart {
  retailer: RetailerId;
  externalCartId: string | null;
  items: RetailerCartItem[];
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  platformFeePaise: number;
  discountPaise: number;
  totalPayablePaise: number;
  minimumOrderPaise?: number | null;
  fees: RetailerFeeLine[];
  priceStatus: RetailerPriceStatus;
  syncedAt: string;
  warnings: string[];
}

export type RetailerPaymentMethod = "upi" | "card" | "cod" | "wallet" | "upi_reserve";

export interface RetailerOrderRequest {
  confirmed: boolean;
  idempotencyKey: string;
  expectedTotalPaise: number;
  paymentMethod: RetailerPaymentMethod;
  deliveryAddressId?: string;
  notes?: string;
}

export interface RetailerOrder {
  orderId: string;
  externalOrderId: string | null;
  retailer: RetailerId;
  status: "pending_confirmation" | "placed" | "payment_required" | "confirmed" | "delivered" | "cancelled" | "failed";
  totalPaise: number;
  paymentMethod: RetailerPaymentMethod;
  paymentActionUrl?: string | null;
  paymentInstructions?: string | null;
  items: RetailerCartItem[];
  placedAt: string;
  statusUpdatedAt: string;
  warnings: string[];
}

export interface RetailerConnectionSummary {
  retailer: RetailerId;
  connected: boolean;
  status: "disconnected" | "connected" | "expired" | "error";
  externalAccountRef: string | null;
  scopes: string[];
  discoveredTools: RetailerToolDescriptor[];
  tokenExpiresAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
  allowlistNotice: string;
}

export interface RetailerComparisonOffer {
  retailer: string;
  retailerType: "live_mcp" | "existing_catalog";
  productName: string;
  brand: string;
  quantity: number;
  unit: RetailerUnit;
  packCount: number;
  itemPricePaise: number;
  unitPricePerKgOrLPaise: number;
  deliveryFeePaise: number;
  platformFeePaise: number;
  unconditionalDiscountPaise: number;
  conditionalDiscountPaise: number;
  conditionalDiscountRule: string | null;
  minimumOrderPaise: number | null;
  totalPayableNowPaise: number;
  available: boolean;
  priceStatus: RetailerPriceStatus;
  lastVerifiedAt: string;
  matchConfidence: "exact" | "variant" | "brand_category";
}

export interface RetailerProductComparison {
  targetProduct: NormalizedRetailerProduct;
  offers: RetailerComparisonOffer[];
  cheapestAvailable: RetailerComparisonOffer | null;
  warnings: string[];
}

export interface RetailerAdapterContext {
  userId: string;
  accessToken: string;
  refreshToken?: string | null;
  discoveredTools?: RetailerToolDescriptor[];
  onToolsDiscovered?: (tools: RetailerToolDescriptor[]) => Promise<void> | void;
  onTokenRefreshed?: (tokens: {
    accessToken: string;
    refreshToken?: string | null;
    expiresAt: string | null;
  }) => Promise<void> | void;
}

export interface RetailerAdapter {
  readonly retailerId: RetailerId;
  readonly displayName: string;
  discoverCapabilities(ctx: RetailerAdapterContext): Promise<RetailerToolDescriptor[]>;
  searchProducts(ctx: RetailerAdapterContext, params: RetailerSearchParams): Promise<RetailerSearchResult>;
  getProductDetails(ctx: RetailerAdapterContext, retailerProductId: string): Promise<NormalizedRetailerProduct>;
  getCart(ctx: RetailerAdapterContext): Promise<RetailerCart>;
  addToCart(ctx: RetailerAdapterContext, retailerProductId: string, quantity: number): Promise<RetailerCart>;
  updateCartItem(ctx: RetailerAdapterContext, retailerProductId: string, quantity: number): Promise<RetailerCart>;
  removeFromCart(ctx: RetailerAdapterContext, retailerProductId: string): Promise<RetailerCart>;
  placeOrder(ctx: RetailerAdapterContext, order: RetailerOrderRequest): Promise<RetailerOrder>;
  getOrders(ctx: RetailerAdapterContext): Promise<RetailerOrder[]>;
  getOrderStatus(ctx: RetailerAdapterContext, externalOrderId: string): Promise<RetailerOrder>;
}
