import { validDiscountTime } from "../savings";
import { BENGALURU_USER_LOCATION, enrichShopsWithLocation } from "../location";
import type { Catalog, Discount, PaymentMethod } from "../types";
import { getProductImageDataUri } from "./product-media";
import { CartError, type CartItemInput, type CartValidationSummary, type ValidatedCartItem } from "./types";

export const MAX_CART_DISTINCT_ITEMS = 50;
export const MAX_CART_ITEM_QUANTITY = 50;

export function getRetailerMinimumOrderPaise(shopId: string): number {
  if (shopId === "shop-a" || shopId === "shop-b" || shopId === "pilot-local") {
    return 0;
  }
  if (/^(dmart|reliance|lulu|metro|spar|star|hypercity)-/i.test(shopId)) {
    return 19900;
  }
  return 9900;
}

function bestInstantDiscount(
  discounts: Discount[],
  shopId: string,
  paymentMethod: PaymentMethod,
  subtotalPaise: number,
  now: number,
): Discount | undefined {
  return discounts
    .filter(
      (d) =>
        validDiscountTime(d, now) &&
        d.shopId === shopId &&
        d.kind === "instant" &&
        d.paymentMethod === paymentMethod &&
        subtotalPaise >= d.minimumItemsPaise,
    )
    .sort((a, b) => b.amountPaise - a.amountPaise || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}

export function validateCartPricing(input: {
  cartId?: string | null;
  retailerId: string;
  retailerName?: string | null;
  items: CartItemInput[];
  paymentMethod: PaymentMethod;
  upiOfferEligible?: boolean;
  catalog: Catalog;
  now?: number;
}): CartValidationSummary {
  const now = input.now ?? Date.now();
  const upiOfferEligible = input.upiOfferEligible ?? true;
  const rawShop = input.catalog.shops.find((s) => s.id === input.retailerId);
  if (!rawShop) {
    throw new CartError("UNKNOWN_RETAILER", `Retailer "${input.retailerId}" is no longer available.`, 400);
  }
  const [enrichedShop] = enrichShopsWithLocation([rawShop], BENGALURU_USER_LOCATION);

  if (input.items.length > MAX_CART_DISTINCT_ITEMS) {
    throw new CartError("INVALID_REQUEST", `Cart cannot exceed ${MAX_CART_DISTINCT_ITEMS} distinct items.`, 400);
  }

  const productMap = new Map(input.catalog.products.map((p) => [p.id, p]));
  const offerMap = new Map(input.catalog.offers.map((o) => [o.id, o]));

  let subtotalPaise = 0;
  let hasPriceChanges = false;
  let hasUnavailableItems = false;
  let totalUnits = 0;
  const warnings: string[] = [];

  const validatedItems: ValidatedCartItem[] = input.items.map((item) => {
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > MAX_CART_ITEM_QUANTITY) {
      throw new CartError(
        "INVALID_REQUEST",
        `Quantity for ${item.productName} must be an integer between 1 and ${MAX_CART_ITEM_QUANTITY}.`,
        400,
      );
    }

    const offer = offerMap.get(item.offerId);
    const product = productMap.get(item.productId);
    const resolvedName = product?.name ?? item.productName;
    const imageUrl = item.imageUrl || getProductImageDataUri(resolvedName, product?.category);

    if (!offer || !product) {
      hasUnavailableItems = true;
      return {
        productId: item.productId,
        offerId: item.offerId,
        productName: resolvedName,
        category: product?.category,
        unit: product?.unit ?? item.unit,
        packageQuantity: item.packageQuantity,
        quantity: item.quantity,
        savedUnitPricePaise: item.savedUnitPricePaise,
        currentUnitPricePaise: item.savedUnitPricePaise,
        lineTotalPaise: 0,
        priceChanged: false,
        available: false,
        availabilityStatus: "expired",
        issue: "This offer has expired or is no longer listed. Remove it before checkout.",
        imageUrl,
      };
    }

    if (offer.shopId !== input.retailerId) {
      throw new CartError(
        "SINGLE_RETAILER_CONFLICT",
        "All cart items must come from the same retailer.",
        409,
        { cartRetailerId: input.retailerId, itemOfferRetailerId: offer.shopId },
      );
    }

    if (!offer.available) {
      hasUnavailableItems = true;
      return {
        productId: product.id,
        offerId: offer.id,
        productName: product.name,
        category: product.category,
        unit: product.unit,
        packageQuantity: offer.packageQuantity,
        quantity: item.quantity,
        savedUnitPricePaise: item.savedUnitPricePaise,
        currentUnitPricePaise: offer.pricePaise,
        lineTotalPaise: 0,
        priceChanged: offer.pricePaise !== item.savedUnitPricePaise,
        available: false,
        availabilityStatus: "out_of_stock",
        issue: "Out of stock at this retailer. Remove it before checkout.",
        imageUrl,
      };
    }

    const lineTotalPaise = offer.pricePaise * item.quantity;
    if (!Number.isSafeInteger(lineTotalPaise) || lineTotalPaise < 0) {
      throw new CartError("CART_VALIDATION_FAILED", "Calculated line total exceeds supported range.", 400);
    }

    const priceChanged = item.savedUnitPricePaise !== offer.pricePaise;
    if (priceChanged) hasPriceChanges = true;
    subtotalPaise += lineTotalPaise;
    totalUnits += item.quantity;

    return {
      productId: product.id,
      offerId: offer.id,
      productName: product.name,
      category: product.category,
      unit: product.unit,
      packageQuantity: offer.packageQuantity,
      quantity: item.quantity,
      savedUnitPricePaise: item.savedUnitPricePaise,
      currentUnitPricePaise: offer.pricePaise,
      lineTotalPaise,
      priceChanged,
      available: true,
      availabilityStatus: "available",
      issue: null,
      imageUrl,
    };
  });

  const effectiveMethod: PaymentMethod =
    input.paymentMethod === "upi" && !upiOfferEligible ? "cash" : input.paymentMethod;
  const discount =
    subtotalPaise > 0
      ? bestInstantDiscount(input.catalog.discounts, enrichedShop.id, effectiveMethod, subtotalPaise, now)
      : undefined;
  const discountPaise = Math.min(discount?.amountPaise ?? 0, subtotalPaise);
  const deliveryFeePaise = subtotalPaise > 0 ? enrichedShop.deliveryFeePaise : 0;
  const finalTotalPaise = subtotalPaise - discountPaise + deliveryFeePaise;

  const minimumOrderPaise = getRetailerMinimumOrderPaise(enrichedShop.id);
  const minimumOrderMet = subtotalPaise >= minimumOrderPaise;
  const minimumOrderShortfallPaise = minimumOrderMet ? 0 : minimumOrderPaise - subtotalPaise;

  if (hasPriceChanges) {
    warnings.push("Some item prices changed since you added them. Current store prices are shown.");
  }
  if (hasUnavailableItems) {
    warnings.push("Remove unavailable or expired items before placing your order.");
  }
  if (subtotalPaise > 0 && !minimumOrderMet) {
    warnings.push(
      `Minimum order for ${enrichedShop.name} is ₹${(minimumOrderPaise / 100).toFixed(0)}. Add ₹${(minimumOrderShortfallPaise / 100).toFixed(0)} more to checkout.`,
    );
  }

  return {
    cartId: input.cartId ?? null,
    retailerId: enrichedShop.id,
    retailerName: enrichedShop.name,
    shop: enrichedShop,
    paymentMethod: input.paymentMethod,
    upiOfferEligible,
    items: validatedItems,
    itemCount: validatedItems.length,
    totalUnits,
    subtotalPaise,
    discountPaise,
    appliedDiscountId: discount?.id ?? null,
    discountDescription: discount
      ? `${input.paymentMethod.toUpperCase()} instant discount (min ₹${(discount.minimumItemsPaise / 100).toFixed(0)})`
      : null,
    deliveryFeePaise,
    finalTotalPaise,
    minimumOrderPaise,
    minimumOrderMet,
    minimumOrderShortfallPaise,
    hasPriceChanges,
    hasUnavailableItems,
    canCheckout: validatedItems.length > 0 && !hasUnavailableItems && minimumOrderMet,
    warnings,
    validatedAt: new Date(now).toISOString(),
  };
}
