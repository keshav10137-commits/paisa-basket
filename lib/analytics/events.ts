export const GROCERY_EVENTS = {
  PRODUCT_SEARCHED: "product_searched",
  PRODUCT_VIEWED: "product_viewed",
  COMPARISON_VIEWED: "comparison_viewed",
  RETAILER_SELECTED: "retailer_selected",
  ADD_TO_CART: "add_to_cart",
  REMOVE_FROM_CART: "remove_from_cart",
  CART_UPDATED: "cart_updated",
  CHECKOUT_STARTED: "checkout_started",
  CHECKOUT_COMPLETED: "checkout_completed",
  CHECKOUT_ABANDONED: "checkout_abandoned",
  ORDER_CREATED: "order_created",
  ORDER_CANCELLED: "order_cancelled",
} as const;

export const TRAVEL_EVENTS = {
  FLIGHT_SEARCH: "flight_search",
  FLIGHT_RESULTS_VIEWED: "flight_results_viewed",
  FLIGHT_PROVIDER_SELECTED: "flight_provider_selected",
  BUS_SEARCH: "bus_search",
  BUS_RESULTS_VIEWED: "bus_results_viewed",
  BUS_PROVIDER_SELECTED: "bus_provider_selected",
} as const;

export const AUTH_EVENTS = {
  SIGNUP_STARTED: "signup_started",
  SIGNUP_COMPLETED: "signup_completed",
  LOGIN_COMPLETED: "login_completed",
  LOGOUT_COMPLETED: "logout_completed",
} as const;

export type DeviceCategory = "mobile" | "tablet" | "desktop" | "server";
export type CartValueBand = "0" | "1-199" | "200-499" | "500-999" | "1000-2499" | "2500+";
export type DiscountAmountBand = "0" | "1-24" | "25-49" | "50-99" | "100+";

export interface BaseEventProps {
  currency?: "INR";
  device_category?: DeviceCategory;
  page_name?: string;
  feature_name?: string;
}

export interface GroceryEventMap {
  [GROCERY_EVENTS.PRODUCT_SEARCHED]: BaseEventProps & {
    query_length: number;
    product_category?: string;
    result_count?: number;
    retailer_id?: string;
  };
  [GROCERY_EVENTS.PRODUCT_VIEWED]: BaseEventProps & {
    product_id: string;
    product_category?: string;
    retailer_id?: string;
  };
  [GROCERY_EVENTS.COMPARISON_VIEWED]: BaseEventProps & {
    product_count: number;
    retailer_id?: string;
    cart_value_band: CartValueBand;
    discount_amount_band: DiscountAmountBand;
    payment_method?: "upi" | "card" | "cash";
  };
  [GROCERY_EVENTS.RETAILER_SELECTED]: BaseEventProps & {
    retailer_id: string;
    product_count?: number;
    cart_value_band?: CartValueBand;
    selection_source?: "compare" | "cart" | "zepto";
  };
  [GROCERY_EVENTS.ADD_TO_CART]: BaseEventProps & {
    retailer_id: string;
    product_category?: string;
    product_count: number;
    cart_value_band: CartValueBand;
    discount_amount_band?: DiscountAmountBand;
    replace_cart?: boolean;
  };
  [GROCERY_EVENTS.REMOVE_FROM_CART]: BaseEventProps & {
    retailer_id: string;
    product_category?: string;
    product_count: number;
    cart_value_band: CartValueBand;
  };
  [GROCERY_EVENTS.CART_UPDATED]: BaseEventProps & {
    retailer_id: string;
    product_count: number;
    cart_value_band: CartValueBand;
    discount_amount_band: DiscountAmountBand;
    action: "quantity_changed" | "cleared" | "payment_changed" | "revalidated";
  };
  [GROCERY_EVENTS.CHECKOUT_STARTED]: BaseEventProps & {
    retailer_id: string;
    product_count: number;
    cart_value_band: CartValueBand;
    discount_amount_band: DiscountAmountBand;
    payment_method: "upi" | "card" | "cash";
  };
  [GROCERY_EVENTS.CHECKOUT_ABANDONED]: BaseEventProps & {
    retailer_id?: string;
    product_count?: number;
    cart_value_band?: CartValueBand;
    payment_method?: "upi" | "card" | "cash";
  };
  [GROCERY_EVENTS.CHECKOUT_COMPLETED]: BaseEventProps & {
    order_id: string;
    retailer_id: string;
    product_count: number;
    cart_value_band: CartValueBand;
    discount_amount_band: DiscountAmountBand;
    payment_method: "upi" | "card" | "cash";
    source: "server" | "client";
  };
  [GROCERY_EVENTS.ORDER_CREATED]: BaseEventProps & {
    order_id: string;
    retailer_id: string;
    product_count: number;
    cart_value_band: CartValueBand;
    discount_amount_band: DiscountAmountBand;
    payment_method: "upi" | "card" | "cash";
    order_status: string;
    source: "server";
  };
  [GROCERY_EVENTS.ORDER_CANCELLED]: BaseEventProps & {
    order_id: string;
    retailer_id: string;
    cart_value_band: CartValueBand;
    source: "server" | "client";
  };
}

export interface TravelEventMap {
  [TRAVEL_EVENTS.FLIGHT_SEARCH]: BaseEventProps & {
    trip_type?: "one_way" | "round_trip";
    passenger_count?: number;
    origin_code?: string;
    destination_code?: string;
  };
  [TRAVEL_EVENTS.FLIGHT_RESULTS_VIEWED]: BaseEventProps & {
    result_count: number;
    cart_value_band?: CartValueBand;
  };
  [TRAVEL_EVENTS.FLIGHT_PROVIDER_SELECTED]: BaseEventProps & {
    provider_id: string;
    cart_value_band?: CartValueBand;
  };
  [TRAVEL_EVENTS.BUS_SEARCH]: BaseEventProps & {
    passenger_count?: number;
    origin_city?: string;
    destination_city?: string;
  };
  [TRAVEL_EVENTS.BUS_RESULTS_VIEWED]: BaseEventProps & {
    result_count: number;
    cart_value_band?: CartValueBand;
  };
  [TRAVEL_EVENTS.BUS_PROVIDER_SELECTED]: BaseEventProps & {
    provider_id: string;
    cart_value_band?: CartValueBand;
  };
}

export interface AuthEventMap {
  [AUTH_EVENTS.SIGNUP_STARTED]: BaseEventProps & {
    method: "email";
  };
  [AUTH_EVENTS.SIGNUP_COMPLETED]: BaseEventProps & {
    method: "email";
  };
  [AUTH_EVENTS.LOGIN_COMPLETED]: BaseEventProps & {
    method: "email" | "demo";
  };
  [AUTH_EVENTS.LOGOUT_COMPLETED]: BaseEventProps;
}

export type AnalyticsEventMap = GroceryEventMap & TravelEventMap & AuthEventMap;
export type AnalyticsEventName = keyof AnalyticsEventMap;

export function bandCartValue(paise: number): CartValueBand {
  const rupees = Math.max(0, paise) / 100;
  if (rupees <= 0) return "0";
  if (rupees < 200) return "1-199";
  if (rupees < 500) return "200-499";
  if (rupees < 1000) return "500-999";
  if (rupees < 2500) return "1000-2499";
  return "2500+";
}

export function bandDiscountAmount(paise: number): DiscountAmountBand {
  const rupees = Math.max(0, paise) / 100;
  if (rupees <= 0) return "0";
  if (rupees < 25) return "1-24";
  if (rupees < 50) return "25-49";
  if (rupees < 100) return "50-99";
  return "100+";
}

export function detectDeviceCategory(): DeviceCategory {
  if (typeof window === "undefined") return "server";
  const w = window.innerWidth;
  if (w > 0 && w < 768) return "mobile";
  if (w >= 768 && w < 1024) return "tablet";
  return "desktop";
}

const FORBIDDEN_KEY_PATTERN =
  /email|phone|mobile|password|passwd|otp|token|secret|authorization|bearer|cookie|session|address|line1|line2|pincode|postal|landmark|card|cvv|pan|upi|payment_?ref|customer_?name|api_?key/i;

const EMAIL_VALUE_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const SECRET_VALUE_PATTERN = /^(re_|phc_|phx_|sk_|pk_|eyJ)|Bearer\s+/i;
const LONG_PHONE_PATTERN = /^\+?\d[\d\s-]{8,14}\d$/;

export function sanitizeAnalyticsProperties(
  input: Record<string, unknown>,
): Record<string, string | number | boolean | null> {
  const clean: Record<string, string | number | boolean | null> = {};

  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (FORBIDDEN_KEY_PATTERN.test(key)) continue;

    if (typeof value === "string") {
      const trimmed = value.trim();
      if (
        EMAIL_VALUE_PATTERN.test(trimmed) ||
        SECRET_VALUE_PATTERN.test(trimmed) ||
        LONG_PHONE_PATTERN.test(trimmed)
      ) {
        continue;
      }
      clean[key] = trimmed.slice(0, 120);
      continue;
    }

    if (typeof value === "number" && Number.isFinite(value)) {
      clean[key] = value;
      continue;
    }

    if (typeof value === "boolean" || value === null) {
      clean[key] = value;
    }
  }

  return clean;
}
