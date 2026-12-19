import type { SupabaseClient } from "@supabase/supabase-js";
import { loadComparisonCatalog } from "../supabase/pilot-catalog";
import type { PaymentMethod } from "../types";
import { getProductImageDataUri } from "./product-media";
import { MAX_CART_DISTINCT_ITEMS, MAX_CART_ITEM_QUANTITY, validateCartPricing } from "./pricing";
import { CartError, type CartItemInput, type CartValidationSummary } from "./types";

interface DbCartRow {
  id: string;
  user_id: string;
  retailer_id: string;
  retailer_name: string;
}

interface DbCartItemRow {
  id: string;
  cart_id: string;
  product_id: string;
  offer_id: string;
  product_name: string;
  unit: "g" | "ml" | "pcs";
  package_quantity: number;
  quantity: number;
  saved_unit_price_paise: number;
  image_url: string | null;
}

function emptyCartSummary(paymentMethod: PaymentMethod, upiOfferEligible: boolean): CartValidationSummary {
  return {
    cartId: null,
    retailerId: null,
    retailerName: null,
    shop: null,
    paymentMethod,
    upiOfferEligible,
    items: [],
    itemCount: 0,
    totalUnits: 0,
    subtotalPaise: 0,
    discountPaise: 0,
    appliedDiscountId: null,
    discountDescription: null,
    deliveryFeePaise: 0,
    finalTotalPaise: 0,
    minimumOrderPaise: 0,
    minimumOrderMet: true,
    minimumOrderShortfallPaise: 0,
    hasPriceChanges: false,
    hasUnavailableItems: false,
    canCheckout: false,
    warnings: [],
    validatedAt: new Date().toISOString(),
  };
}

async function fetchUserCart(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ cart: DbCartRow | null; items: DbCartItemRow[] }> {
  const { data: cart, error: cartError } = await supabase
    .from("grocery_carts")
    .select("id,user_id,retailer_id,retailer_name")
    .eq("user_id", userId)
    .maybeSingle();

  if (cartError) {
    throw new CartError("CART_VALIDATION_FAILED", "Could not read your grocery cart.", 503);
  }
  if (!cart) {
    return { cart: null, items: [] };
  }

  const { data: items, error: itemsError } = await supabase
    .from("grocery_cart_items")
    .select("id,cart_id,product_id,offer_id,product_name,unit,package_quantity,quantity,saved_unit_price_paise,image_url")
    .eq("cart_id", cart.id)
    .order("created_at", { ascending: true });

  if (itemsError) {
    throw new CartError("CART_VALIDATION_FAILED", "Could not load cart items.", 503);
  }

  return {
    cart: cart as DbCartRow,
    items: (items ?? []) as DbCartItemRow[],
  };
}

export async function getValidatedCart(
  supabase: SupabaseClient,
  userId: string,
  paymentMethod: PaymentMethod = "upi",
  upiOfferEligible: boolean = true,
): Promise<CartValidationSummary> {
  const { cart, items } = await fetchUserCart(supabase, userId);
  if (!cart || items.length === 0) {
    return emptyCartSummary(paymentMethod, upiOfferEligible);
  }

  const pilot = await loadComparisonCatalog();
  const mapped: CartItemInput[] = items.map((row) => ({
    productId: row.product_id,
    offerId: row.offer_id,
    productName: row.product_name,
    unit: row.unit,
    packageQuantity: row.package_quantity,
    quantity: row.quantity,
    savedUnitPricePaise: row.saved_unit_price_paise,
    imageUrl: row.image_url,
  }));

  return validateCartPricing({
    cartId: cart.id,
    retailerId: cart.retailer_id,
    retailerName: cart.retailer_name,
    items: mapped,
    paymentMethod,
    upiOfferEligible,
    catalog: pilot.catalog,
  });
}

export async function addCartItem(
  supabase: SupabaseClient,
  userId: string,
  input: {
    offerId: string;
    quantity?: number;
    replaceCart?: boolean;
    paymentMethod?: PaymentMethod;
    upiOfferEligible?: boolean;
  },
): Promise<CartValidationSummary> {
  const quantity = input.quantity ?? 1;
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > MAX_CART_ITEM_QUANTITY) {
    throw new CartError("INVALID_REQUEST", `Quantity must be between 1 and ${MAX_CART_ITEM_QUANTITY}.`, 400);
  }

  const pilot = await loadComparisonCatalog();
  const offer = pilot.catalog.offers.find((o) => o.id === input.offerId);
  if (!offer) {
    throw new CartError("OFFER_NOT_FOUND", "Selected store offer was not found.", 404);
  }
  if (!offer.available) {
    throw new CartError("OUT_OF_STOCK", "This product is currently out of stock.", 422);
  }

  const product = pilot.catalog.products.find((p) => p.id === offer.productId);
  const shop = pilot.catalog.shops.find((s) => s.id === offer.shopId);
  if (!product || !shop) {
    throw new CartError("OFFER_NOT_FOUND", "Offer metadata is incomplete.", 404);
  }

  const existing = await fetchUserCart(supabase, userId);
  if (existing.cart && existing.cart.retailer_id !== shop.id) {
    if (!input.replaceCart) {
      throw new CartError(
        "SINGLE_RETAILER_CONFLICT",
        `Your cart currently has items from ${existing.cart.retailer_name}. Clear or replace your cart to order from ${shop.name}.`,
        409,
        {
          currentRetailerId: existing.cart.retailer_id,
          currentRetailerName: existing.cart.retailer_name,
          requestedRetailerId: shop.id,
          requestedRetailerName: shop.name,
        },
      );
    }
    await supabase.from("grocery_carts").delete().eq("id", existing.cart.id).eq("user_id", userId);
  }

  let cartId = existing.cart && existing.cart.retailer_id === shop.id ? existing.cart.id : null;
  if (!cartId) {
    const { data: createdCart, error: createCartError } = await supabase
      .from("grocery_carts")
      .insert({
        user_id: userId,
        retailer_id: shop.id,
        retailer_name: shop.name,
      })
      .select("id")
      .single();

    if (createCartError || !createdCart) {
      throw new CartError("CART_VALIDATION_FAILED", "Could not create grocery cart.", 500);
    }
    cartId = createdCart.id;
  }

  const existingItem =
    existing.cart && existing.cart.id === cartId
      ? existing.items.find((item) => item.offer_id === offer.id)
      : undefined;

  if (!existingItem && existing.cart?.id === cartId && existing.items.length >= MAX_CART_DISTINCT_ITEMS) {
    throw new CartError("INVALID_REQUEST", `Cart cannot exceed ${MAX_CART_DISTINCT_ITEMS} distinct items.`, 400);
  }

  const nextQty = (existingItem?.quantity ?? 0) + quantity;
  if (nextQty > MAX_CART_ITEM_QUANTITY) {
    throw new CartError("INVALID_REQUEST", `Maximum quantity per item is ${MAX_CART_ITEM_QUANTITY}.`, 400);
  }

  const imageUrl = getProductImageDataUri(product.name, product.category);
  if (existingItem) {
    const { error: updateError } = await supabase
      .from("grocery_cart_items")
      .update({
        quantity: nextQty,
        saved_unit_price_paise: offer.pricePaise,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingItem.id)
      .eq("cart_id", cartId);
    if (updateError) {
      throw new CartError("CART_VALIDATION_FAILED", "Could not update cart item quantity.", 500);
    }
  } else {
    const { error: insertError } = await supabase.from("grocery_cart_items").insert({
      cart_id: cartId,
      product_id: product.id,
      offer_id: offer.id,
      product_name: product.name,
      unit: product.unit,
      package_quantity: offer.packageQuantity,
      quantity: nextQty,
      saved_unit_price_paise: offer.pricePaise,
      image_url: imageUrl,
    });
    if (insertError) {
      throw new CartError("CART_VALIDATION_FAILED", "Could not add item to cart.", 500);
    }
  }

  return getValidatedCart(supabase, userId, input.paymentMethod ?? "upi", input.upiOfferEligible ?? true);
}

export async function loadSingleShopPlanIntoCart(
  supabase: SupabaseClient,
  userId: string,
  input: {
    shopId: string;
    lines: Array<{ offerId: string; quantity: number }>;
    replaceCart?: boolean;
    paymentMethod?: PaymentMethod;
    upiOfferEligible?: boolean;
  },
): Promise<CartValidationSummary> {
  if (!input.lines.length || input.lines.length > MAX_CART_DISTINCT_ITEMS) {
    throw new CartError("INVALID_REQUEST", "Provide 1 to 50 items to load into cart.", 400);
  }
  const pilot = await loadComparisonCatalog();
  const shop = pilot.catalog.shops.find((s) => s.id === input.shopId);
  if (!shop) {
    throw new CartError("UNKNOWN_RETAILER", "Selected retailer was not found.", 404);
  }

  const existing = await fetchUserCart(supabase, userId);
  if (existing.cart && !input.replaceCart) {
    if (existing.cart.retailer_id !== shop.id) {
      throw new CartError(
        "SINGLE_RETAILER_CONFLICT",
        `Your cart currently has items from ${existing.cart.retailer_name}. Replace your cart to load ${shop.name}?`,
        409,
        {
          currentRetailerId: existing.cart.retailer_id,
          currentRetailerName: existing.cart.retailer_name,
          requestedRetailerId: shop.id,
          requestedRetailerName: shop.name,
        },
      );
    }
  }

  const rowsToInsert = input.lines.map((line) => {
    const offer = pilot.catalog.offers.find((o) => o.id === line.offerId && o.shopId === shop.id);
    if (!offer) {
      throw new CartError("OFFER_NOT_FOUND", `Offer ${line.offerId} is unavailable at ${shop.name}.`, 404);
    }
    if (!offer.available) {
      throw new CartError("OUT_OF_STOCK", `Offer ${line.offerId} is currently out of stock.`, 422);
    }
    const product = pilot.catalog.products.find((p) => p.id === offer.productId);
    if (!product) {
      throw new CartError("OFFER_NOT_FOUND", `Product ${offer.productId} not found.`, 404);
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.quantity > MAX_CART_ITEM_QUANTITY) {
      throw new CartError("INVALID_REQUEST", `Quantity must be between 1 and ${MAX_CART_ITEM_QUANTITY}.`, 400);
    }
    return {
      product_id: product.id,
      offer_id: offer.id,
      product_name: product.name,
      unit: product.unit,
      package_quantity: offer.packageQuantity,
      quantity: line.quantity,
      saved_unit_price_paise: offer.pricePaise,
      image_url: getProductImageDataUri(product.name, product.category),
    };
  });

  if (existing.cart) {
    await supabase.from("grocery_carts").delete().eq("id", existing.cart.id).eq("user_id", userId);
  }

  const { data: createdCart, error: cartError } = await supabase
    .from("grocery_carts")
    .insert({ user_id: userId, retailer_id: shop.id, retailer_name: shop.name })
    .select("id")
    .single();
  if (cartError || !createdCart) {
    throw new CartError("CART_VALIDATION_FAILED", "Could not initialize cart.", 500);
  }

  const { error: itemsError } = await supabase
    .from("grocery_cart_items")
    .insert(rowsToInsert.map((row) => ({ ...row, cart_id: createdCart.id })));
  if (itemsError) {
    await supabase.from("grocery_carts").delete().eq("id", createdCart.id).eq("user_id", userId);
    throw new CartError("CART_VALIDATION_FAILED", "Could not save items to cart.", 500);
  }

  return getValidatedCart(supabase, userId, input.paymentMethod ?? "upi", input.upiOfferEligible ?? true);
}

export async function updateCartItemQuantity(
  supabase: SupabaseClient,
  userId: string,
  input: {
    offerId: string;
    quantity: number;
    paymentMethod?: PaymentMethod;
    upiOfferEligible?: boolean;
  },
): Promise<CartValidationSummary> {
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 0 || input.quantity > MAX_CART_ITEM_QUANTITY) {
    throw new CartError("INVALID_REQUEST", `Quantity must be between 0 and ${MAX_CART_ITEM_QUANTITY}.`, 400);
  }

  const existing = await fetchUserCart(supabase, userId);
  if (!existing.cart) {
    throw new CartError("CART_EMPTY", "Your cart is empty.", 404);
  }

  const item = existing.items.find((i) => i.offer_id === input.offerId);
  if (!item) {
    throw new CartError("OFFER_NOT_FOUND", "Item not found in cart.", 404);
  }

  if (input.quantity === 0) {
    await supabase.from("grocery_cart_items").delete().eq("id", item.id).eq("cart_id", existing.cart.id);
    if (existing.items.length <= 1) {
      await supabase.from("grocery_carts").delete().eq("id", existing.cart.id).eq("user_id", userId);
    }
  } else {
    const pilot = await loadComparisonCatalog();
    const offer = pilot.catalog.offers.find((o) => o.id === input.offerId);
    if (offer && !offer.available) {
      throw new CartError("OUT_OF_STOCK", "Cannot increase quantity for an out-of-stock item.", 422);
    }
    const { error } = await supabase
      .from("grocery_cart_items")
      .update({
        quantity: input.quantity,
        ...(offer ? { saved_unit_price_paise: offer.pricePaise } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", item.id)
      .eq("cart_id", existing.cart.id);
    if (error) {
      throw new CartError("CART_VALIDATION_FAILED", "Could not update cart quantity.", 500);
    }
  }

  return getValidatedCart(supabase, userId, input.paymentMethod ?? "upi", input.upiOfferEligible ?? true);
}

export async function removeCartItem(
  supabase: SupabaseClient,
  userId: string,
  offerId: string,
  paymentMethod: PaymentMethod = "upi",
  upiOfferEligible: boolean = true,
): Promise<CartValidationSummary> {
  return updateCartItemQuantity(supabase, userId, {
    offerId,
    quantity: 0,
    paymentMethod,
    upiOfferEligible,
  });
}

export async function clearUserCart(supabase: SupabaseClient, userId: string): Promise<void> {
  const { error } = await supabase.from("grocery_carts").delete().eq("user_id", userId);
  if (error) {
    throw new CartError("CART_VALIDATION_FAILED", "Could not clear cart.", 500);
  }
}
