import { computeUnitPricePaise, extractBrand, parsePackQuantity, toPaise } from "../normalize";
import type {
  NormalizedRetailerProduct,
  RetailerAdapter,
  RetailerAdapterContext,
  RetailerCart,
  RetailerCartItem,
  RetailerFeeLine,
  RetailerOrder,
  RetailerOrderRequest,
  RetailerPriceStatus,
  RetailerSearchParams,
  RetailerSearchResult,
  RetailerToolDescriptor,
} from "../types";
import { ZeptoIntegrationError } from "./errors";
import { ZeptoMcpClient, type McpToolCallResult } from "./mcp-client";

type CapabilityKind =
  | "search"
  | "product_details"
  | "location"
  | "cart_get"
  | "cart_add"
  | "cart_update"
  | "cart_remove"
  | "checkout"
  | "orders_list"
  | "order_status";

const CAPABILITY_RULES: Record<CapabilityKind, RegExp[]> = {
  search: [/search.*(product|catalog|item)/i, /catalog.*search/i, /find.*product/i, /^search$/i, /search/i],
  product_details: [/(product|item|catalog).*(detail|lookup|get|info)/i, /lookup/i, /get_product/i],
  location: [/(location|address|store).*(search|lookup|set|select|list)/i, /set_location/i, /location/i],
  cart_get: [/(get|view|fetch|read|list).*cart/i, /cart.*(get|view|details)/i, /^cart$/i],
  cart_add: [/add.*(to.*cart|cart|item)/i, /cart.*add/i],
  cart_update: [/update.*(cart|quantity|qty|item)/i, /cart.*update/i, /modify.*cart/i],
  cart_remove: [/(remove|delete|clear).*(cart|item)/i, /cart.*remove/i],
  checkout: [/(place|create|submit|confirm).*order/i, /checkout/i, /order.*place/i],
  orders_list: [/(list|get|fetch|history).*orders/i, /order.*history/i, /past.*orders/i],
  order_status: [/(get|track|check).*order.*(status|detail)/i, /order.*status/i, /get_order/i],
};

export function selectToolForCapability(
  tools: RetailerToolDescriptor[],
  capability: CapabilityKind,
): RetailerToolDescriptor | null {
  const rules = CAPABILITY_RULES[capability];
  for (const regex of rules) {
    const match = tools.find((tool) => regex.test(tool.name) || (tool.description && regex.test(tool.description)));
    if (match) return match;
  }
  return null;
}

/**
 * Inspects a discovered MCP tool's JSON Schema and fills matching argument names dynamically
 * without inventing undocumented fields.
 */
export function buildToolArguments(
  tool: RetailerToolDescriptor,
  semanticMap: Record<string, unknown>,
  aliases: Record<string, string[]>,
): Record<string, unknown> {
  const props = (tool.inputSchema?.properties ?? {}) as Record<string, unknown>;
  const propKeys = Object.keys(props);
  if (propKeys.length === 0) {
    const fallback: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(semanticMap)) {
      if (val !== undefined && val !== null && val !== "") fallback[key] = val;
    }
    return fallback;
  }

  const out: Record<string, unknown> = {};
  for (const [semanticKey, value] of Object.entries(semanticMap)) {
    if (value === undefined || value === null || value === "") continue;
    const candidateNames = [semanticKey, ...(aliases[semanticKey] ?? [])];
    const matchedProp = propKeys.find((prop) =>
      candidateNames.some((alias) => prop.toLowerCase() === alias.toLowerCase()),
    );
    if (matchedProp) {
      out[matchedProp] = value;
    }
  }
  return out;
}

export function extractStructuredPayload(result: McpToolCallResult): Record<string, unknown> {
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent;
  }
  const textBlocks = (result.content ?? [])
    .map((block) => (typeof block.text === "string" ? block.text.trim() : ""))
    .filter(Boolean);

  for (const block of textBlocks) {
    try {
      const parsed = JSON.parse(block) as unknown;
      if (Array.isArray(parsed)) return { items: parsed };
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      // Not raw JSON, continue searching or wrap text.
    }
  }

  return { rawText: textBlocks.join("\n") };
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

function pickBoolean(obj: Record<string, unknown>, keys: string[], fallback: boolean): boolean {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "boolean") return val;
  }
  return fallback;
}

function pickPricePaise(obj: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const val = obj[key];
    if (val === undefined || val === null) continue;
    const assumePaise = key.toLowerCase().includes("paise");
    const parsed = toPaise(val, assumePaise);
    if (parsed > 0) return parsed;
  }
  return 0;
}

export function normalizeZeptoProductRecord(
  raw: Record<string, unknown>,
  verifiedAt: string,
  priceStatusOverride?: RetailerPriceStatus,
): NormalizedRetailerProduct {
  const id =
    pickString(raw, ["retailerProductId", "productId", "product_id", "id", "sku", "skuId", "itemId", "variantId"]) ||
    `zepto-${Math.random().toString(36).slice(2, 10)}`;
  const name = pickString(raw, ["name", "productName", "title", "displayName", "itemName"]) || id;
  const weightHint = pickString(raw, ["packSize", "weight", "quantityLabel", "size", "unitLabel", "variant"]) || name;
  const parsedPack = parsePackQuantity(weightHint);
  const pricePaise = pickPricePaise(raw, [
    "pricePaise",
    "sellingPricePaise",
    "price_paise",
    "discountedPrice",
    "sellingPrice",
    "offerPrice",
    "price",
    "mrp",
  ]);
  const mrpPaise = pickPricePaise(raw, ["mrpPaise", "mrp_paise", "mrp", "listPrice"]);
  const inStock = pickBoolean(raw, ["available", "inStock", "in_stock", "isAvailable"], true);
  const stockCount = typeof raw.stockCount === "number" ? raw.stockCount : typeof raw.inventory === "number" ? raw.inventory : null;
  const available = inStock && (stockCount === null || stockCount > 0);
  const priceStatus: RetailerPriceStatus =
    priceStatusOverride ?? (!available ? "unavailable" : pricePaise > 0 ? "live" : "unverified");

  const imageUrl =
    pickString(raw, ["imageUrl", "image_url", "image", "thumbnail", "thumbnailUrl"]) ||
    (Array.isArray(raw.images) && typeof raw.images[0] === "string" ? raw.images[0] : null);

  return {
    productId: id,
    retailerProductId: id,
    productName: name,
    brand: extractBrand(name, pickString(raw, ["brand", "brandName"])),
    category: pickString(raw, ["category", "categoryName", "department"]) || "Groceries",
    quantity: parsedPack.quantity,
    unit: parsedPack.unit,
    unitPricePaise: computeUnitPricePaise(pricePaise, parsedPack.quantity, parsedPack.unit),
    totalPricePaise: pricePaise,
    mrpPaise: mrpPaise > 0 ? mrpPaise : null,
    retailer: "zepto",
    retailerName: "Zepto",
    imageUrl,
    available,
    stockCount,
    priceStatus,
    lastVerifiedAt: verifiedAt,
    deliveryEtaText: pickString(raw, ["eta", "deliveryEta", "deliveryTime"]),
    variantLabel: parsedPack.label,
    rawMetadata: raw,
  };
}

export function normalizeZeptoCartPayload(payload: Record<string, unknown>, syncedAt: string): RetailerCart {
  const rawItems = (
    Array.isArray(payload.items)
      ? payload.items
      : Array.isArray(payload.cartItems)
        ? payload.cartItems
        : Array.isArray(payload.lineItems)
          ? payload.lineItems
          : []
  ) as Record<string, unknown>[];

  const items: RetailerCartItem[] = rawItems.map((item) => {
    const id = pickString(item, ["retailerProductId", "productId", "product_id", "itemId", "id", "skuId"]) || "item";
    const name = pickString(item, ["productName", "name", "title"]) || id;
    const qty = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : typeof item.qty === "number" && item.qty > 0 ? item.qty : 1;
    const unitPricePaise = pickPricePaise(item, ["unitPricePaise", "pricePaise", "price", "sellingPrice", "unitPrice"]);
    const lineTotalPaise =
      pickPricePaise(item, ["lineTotalPaise", "totalPaise", "lineTotal", "total"]) || unitPricePaise * qty;
    const parsedPack = parsePackQuantity(pickString(item, ["packSize", "weight", "variant"]) || name);
    return {
      retailerProductId: id,
      cartItemId: pickString(item, ["cartItemId", "lineId"]) ?? undefined,
      productName: name,
      brand: extractBrand(name, pickString(item, ["brand"])),
      quantity: qty,
      packQuantity: parsedPack.quantity,
      unit: parsedPack.unit,
      unitPricePaise: unitPricePaise || Math.round(lineTotalPaise / qty),
      lineTotalPaise,
      available: pickBoolean(item, ["available", "inStock", "in_stock"], true),
      imageUrl: pickString(item, ["imageUrl", "image"]),
    };
  });

  const computedSubtotal = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
  const itemsSubtotalPaise =
    pickPricePaise(payload, ["itemsSubtotalPaise", "subtotalPaise", "itemTotal", "subtotal"]) || computedSubtotal;
  const deliveryFeePaise = pickPricePaise(payload, ["deliveryFeePaise", "deliveryFee", "deliveryCharge"]);
  const platformFeePaise = pickPricePaise(payload, ["platformFeePaise", "handlingFeePaise", "handlingFee", "platformFee"]);
  const discountPaise = pickPricePaise(payload, ["discountPaise", "discount", "totalDiscount"]);
  const totalPayablePaise =
    pickPricePaise(payload, ["totalPayablePaise", "totalPaise", "grandTotal", "payableAmount", "total"]) ||
    Math.max(0, itemsSubtotalPaise + deliveryFeePaise + platformFeePaise - discountPaise);

  const fees: RetailerFeeLine[] = [];
  if (deliveryFeePaise > 0) fees.push({ label: "Zepto delivery fee", amountPaise: deliveryFeePaise, kind: "delivery" });
  if (platformFeePaise > 0) fees.push({ label: "Handling / platform fee", amountPaise: platformFeePaise, kind: "platform" });
  if (discountPaise > 0) fees.push({ label: "Applied cart discount", amountPaise: -discountPaise, kind: "discount" });

  const warnings: string[] = [
    "This cart belongs to your connected Zepto MCP session and is separate from your local PaisaBasket comparison list.",
  ];
  if (typeof payload.rawText === "string" && payload.rawText && items.length === 0) {
    warnings.push(payload.rawText.slice(0, 240));
  }

  return {
    retailer: "zepto",
    externalCartId: pickString(payload, ["cartId", "externalCartId", "id"]),
    items,
    itemsSubtotalPaise,
    deliveryFeePaise,
    platformFeePaise,
    discountPaise,
    totalPayablePaise,
    minimumOrderPaise: pickPricePaise(payload, ["minimumOrderPaise", "minOrderValue"]) || null,
    fees,
    priceStatus: items.length > 0 || totalPayablePaise > 0 ? "live" : "unverified",
    syncedAt,
    warnings,
  };
}

function normalizeZeptoOrderPayload(
  payload: Record<string, unknown>,
  fallback: Partial<RetailerOrder> = {},
): RetailerOrder {
  const now = new Date().toISOString();
  const externalOrderId = pickString(payload, ["orderId", "externalOrderId", "id", "orderNumber"]);
  const rawStatus = (pickString(payload, ["status", "orderStatus", "state"]) || fallback.status || "placed").toLowerCase();
  const paymentActionUrl = pickString(payload, ["paymentUrl", "paymentActionUrl", "upiLink", "checkoutUrl", "redirectUrl"]);

  let status: RetailerOrder["status"] = "placed";
  if (paymentActionUrl || rawStatus.includes("payment_pending") || rawStatus.includes("requires_payment")) {
    status = "payment_required";
  } else if (rawStatus.includes("confirm")) {
    status = "confirmed";
  } else if (rawStatus.includes("deliver")) {
    status = "delivered";
  } else if (rawStatus.includes("cancel")) {
    status = "cancelled";
  } else if (rawStatus.includes("fail")) {
    status = "failed";
  }

  const totalPaise =
    pickPricePaise(payload, ["totalPaise", "payableAmount", "totalAmount", "grandTotal", "total"]) ||
    fallback.totalPaise ||
    0;

  return {
    orderId: fallback.orderId || externalOrderId || `zepto-ord-${Date.now()}`,
    externalOrderId,
    retailer: "zepto",
    status,
    totalPaise,
    paymentMethod: fallback.paymentMethod || "upi",
    paymentActionUrl,
    paymentInstructions: paymentActionUrl
      ? "Complete payment using the official Zepto payment link before the order is confirmed."
      : pickString(payload, ["message", "instructions"]),
    items: fallback.items ?? [],
    placedAt: pickString(payload, ["createdAt", "placedAt"]) || now,
    statusUpdatedAt: now,
    warnings: paymentActionUrl
      ? ["External Zepto payment action is required before fulfillment begins."]
      : [],
  };
}

export class ZeptoMcpAdapter implements RetailerAdapter {
  public readonly retailerId = "zepto" as const;
  public readonly displayName = "Zepto";

  private createClient(ctx: RetailerAdapterContext): ZeptoMcpClient {
    return new ZeptoMcpClient({
      accessToken: ctx.accessToken,
      refreshToken: ctx.refreshToken,
      onTokenRefreshed: ctx.onTokenRefreshed,
    });
  }

  private async ensureTools(ctx: RetailerAdapterContext, client: ZeptoMcpClient): Promise<RetailerToolDescriptor[]> {
    if (ctx.discoveredTools && ctx.discoveredTools.length > 0) {
      return ctx.discoveredTools;
    }
    const tools = await client.listTools();
    if (ctx.onToolsDiscovered) {
      await ctx.onToolsDiscovered(tools);
    }
    return tools;
  }

  async discoverCapabilities(ctx: RetailerAdapterContext): Promise<RetailerToolDescriptor[]> {
    const client = this.createClient(ctx);
    const tools = await client.listTools();
    if (ctx.onToolsDiscovered) {
      await ctx.onToolsDiscovered(tools);
    }
    return tools;
  }

  async searchProducts(ctx: RetailerAdapterContext, params: RetailerSearchParams): Promise<RetailerSearchResult> {
    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);

    // Optional location binding if user provided a location and Zepto exposes a location tool
    if (params.location?.trim()) {
      const locationTool = selectToolForCapability(tools, "location");
      if (locationTool) {
        const locArgs = buildToolArguments(
          locationTool,
          { query: params.location.trim(), location: params.location.trim() },
          { query: ["q", "address", "pincode", "area", "search"], location: ["address", "city", "area"] },
        );
        if (Object.keys(locArgs).length > 0) {
          await client.callTool(locationTool.name, locArgs, { idempotent: true }).catch(() => null);
        }
      }
    }

    const searchTool = selectToolForCapability(tools, "search");
    if (!searchTool) {
      throw new ZeptoIntegrationError(
        "UNSUPPORTED_TOOL",
        "No live product search tool was exposed by Zepto MCP for this session.",
        501,
        { discoveredTools: tools.map((t) => t.name) },
      );
    }

    const args = buildToolArguments(
      searchTool,
      {
        query: params.query,
        category: params.category,
        location: params.location,
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
      {
        query: ["q", "search_query", "keyword", "search", "term", "product_name"],
        category: ["category_name", "department", "filter_category"],
        location: ["address", "pincode", "city", "area"],
        page: ["page_number", "offset"],
        limit: ["page_size", "size", "max_results"],
      },
    );

    const rawResult = await client.callTool(searchTool.name, args, { idempotent: true });
    const payload = extractStructuredPayload(rawResult);
    const verifiedAt = new Date().toISOString();
    const rawList = (
      Array.isArray(payload.products)
        ? payload.products
        : Array.isArray(payload.items)
          ? payload.items
          : Array.isArray(payload.results)
            ? payload.results
            : []
    ) as Record<string, unknown>[];

    const products = rawList.map((item) => normalizeZeptoProductRecord(item, verifiedAt));
    const warnings: string[] = [];
    if (products.length === 0 && typeof payload.rawText === "string" && payload.rawText) {
      warnings.push("Zepto MCP returned text output without structured product rows.");
    }

    return {
      retailer: "zepto",
      query: params.query,
      products,
      page: params.page ?? 1,
      hasMore: Boolean(payload.hasMore || payload.nextPage || payload.nextCursor),
      verifiedAt,
      source: "live_mcp",
      locationApplied: params.location ?? null,
      warnings,
    };
  }

  async getProductDetails(ctx: RetailerAdapterContext, retailerProductId: string): Promise<NormalizedRetailerProduct> {
    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const detailTool = selectToolForCapability(tools, "product_details");
    if (!detailTool) {
      throw new ZeptoIntegrationError(
        "UNSUPPORTED_TOOL",
        "Zepto MCP did not expose a dedicated product lookup tool for this session.",
        501,
      );
    }

    const args = buildToolArguments(
      detailTool,
      { productId: retailerProductId },
      { productId: ["product_id", "id", "sku", "sku_id", "item_id", "variant_id"] },
    );

    const rawResult = await client.callTool(detailTool.name, args, { idempotent: true });
    const payload = extractStructuredPayload(rawResult);
    const productObj = (payload.product && typeof payload.product === "object" ? payload.product : payload) as Record<string, unknown>;
    return normalizeZeptoProductRecord({ id: retailerProductId, ...productObj }, new Date().toISOString());
  }

  async getCart(ctx: RetailerAdapterContext): Promise<RetailerCart> {
    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const cartTool = selectToolForCapability(tools, "cart_get");
    if (!cartTool) {
      throw new ZeptoIntegrationError(
        "UNSUPPORTED_TOOL",
        "Zepto MCP did not expose a cart retrieval tool for this session.",
        501,
      );
    }
    const rawResult = await client.callTool(cartTool.name, {}, { idempotent: true });
    return normalizeZeptoCartPayload(extractStructuredPayload(rawResult), new Date().toISOString());
  }

  async addToCart(ctx: RetailerAdapterContext, retailerProductId: string, quantity: number): Promise<RetailerCart> {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 50) {
      throw new ZeptoIntegrationError("CART_ERROR", "Quantity must be between 1 and 50 packs.", 400);
    }
    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const addTool = selectToolForCapability(tools, "cart_add");
    if (!addTool) {
      throw new ZeptoIntegrationError("UNSUPPORTED_TOOL", "Zepto MCP did not expose an add-to-cart tool.", 501);
    }

    const args = buildToolArguments(
      addTool,
      { productId: retailerProductId, quantity },
      {
        productId: ["product_id", "id", "item_id", "sku_id", "variant_id"],
        quantity: ["qty", "count", "units"],
      },
    );
    const rawResult = await client.callTool(addTool.name, args);
    const payload = extractStructuredPayload(rawResult);
    if (Array.isArray(payload.items) || Array.isArray(payload.cartItems)) {
      return normalizeZeptoCartPayload(payload, new Date().toISOString());
    }
    return this.getCart(ctx);
  }

  async updateCartItem(ctx: RetailerAdapterContext, retailerProductId: string, quantity: number): Promise<RetailerCart> {
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
      throw new ZeptoIntegrationError("CART_ERROR", "Quantity must be between 0 and 50.", 400);
    }
    if (quantity === 0) {
      return this.removeFromCart(ctx, retailerProductId);
    }

    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const updateTool = selectToolForCapability(tools, "cart_update");
    if (!updateTool) {
      throw new ZeptoIntegrationError("UNSUPPORTED_TOOL", "Zepto MCP did not expose a cart quantity update tool.", 501);
    }

    const args = buildToolArguments(
      updateTool,
      { productId: retailerProductId, quantity },
      {
        productId: ["product_id", "id", "item_id", "cart_item_id", "sku_id"],
        quantity: ["qty", "count", "new_quantity"],
      },
    );
    const rawResult = await client.callTool(updateTool.name, args);
    const payload = extractStructuredPayload(rawResult);
    if (Array.isArray(payload.items) || Array.isArray(payload.cartItems)) {
      return normalizeZeptoCartPayload(payload, new Date().toISOString());
    }
    return this.getCart(ctx);
  }

  async removeFromCart(ctx: RetailerAdapterContext, retailerProductId: string): Promise<RetailerCart> {
    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const removeTool = selectToolForCapability(tools, "cart_remove");
    if (!removeTool) {
      throw new ZeptoIntegrationError("UNSUPPORTED_TOOL", "Zepto MCP did not expose a remove-from-cart tool.", 501);
    }

    const args = buildToolArguments(
      removeTool,
      { productId: retailerProductId },
      { productId: ["product_id", "id", "item_id", "cart_item_id", "sku_id"] },
    );
    const rawResult = await client.callTool(removeTool.name, args);
    const payload = extractStructuredPayload(rawResult);
    if (Array.isArray(payload.items) || Array.isArray(payload.cartItems)) {
      return normalizeZeptoCartPayload(payload, new Date().toISOString());
    }
    return this.getCart(ctx);
  }

  async placeOrder(ctx: RetailerAdapterContext, order: RetailerOrderRequest): Promise<RetailerOrder> {
    if (!order.confirmed) {
      throw new ZeptoIntegrationError(
        "ORDER_CONFIRMATION_REQUIRED",
        "Explicit customer confirmation is required before placing a Zepto order.",
        400,
      );
    }
    if (!order.idempotencyKey || order.idempotencyKey.trim().length < 8) {
      throw new ZeptoIntegrationError(
        "ORDER_FAILED",
        "A valid idempotency key is required to prevent duplicate Zepto orders.",
        400,
      );
    }

    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const checkoutTool = selectToolForCapability(tools, "checkout");
    if (!checkoutTool) {
      throw new ZeptoIntegrationError(
        "UNSUPPORTED_TOOL",
        "Zepto MCP did not expose a checkout or order placement tool for this session.",
        501,
      );
    }

    // Retrieve latest live cart right before placement to catch price changes or empty carts
    const latestCart = await this.getCart(ctx);
    if (latestCart.items.length === 0) {
      throw new ZeptoIntegrationError("CART_ERROR", "Your Zepto cart is empty. Add items before checking out.", 400);
    }

    if (latestCart.totalPayablePaise !== order.expectedTotalPaise) {
      throw new ZeptoIntegrationError(
        "PRICE_CHANGED",
        `Zepto cart total changed from ₹${(order.expectedTotalPaise / 100).toFixed(2)} to ₹${(latestCart.totalPayablePaise / 100).toFixed(2)}. Please review and confirm the updated total.`,
        409,
        {
          expectedTotalPaise: order.expectedTotalPaise,
          latestTotalPaise: latestCart.totalPayablePaise,
          latestCart,
        },
      );
    }

    const args = buildToolArguments(
      checkoutTool,
      {
        paymentMethod: order.paymentMethod,
        deliveryAddressId: order.deliveryAddressId,
        idempotencyKey: order.idempotencyKey,
        confirm: true,
        notes: order.notes,
      },
      {
        paymentMethod: ["payment_method", "paymentMode", "payment_mode", "payment"],
        deliveryAddressId: ["address_id", "delivery_address_id", "addressId"],
        idempotencyKey: ["idempotency_key", "request_id"],
        confirm: ["confirmed", "is_confirmed"],
        notes: ["instructions", "delivery_instructions"],
      },
    );

    const rawResult = await client.callTool(checkoutTool.name, args);
    return normalizeZeptoOrderPayload(extractStructuredPayload(rawResult), {
      totalPaise: latestCart.totalPayablePaise,
      paymentMethod: order.paymentMethod,
      items: latestCart.items,
    });
  }

  async getOrders(ctx: RetailerAdapterContext): Promise<RetailerOrder[]> {
    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const ordersTool = selectToolForCapability(tools, "orders_list");
    if (!ordersTool) {
      throw new ZeptoIntegrationError(
        "UNSUPPORTED_TOOL",
        "Zepto MCP did not expose an order history tool for this session.",
        501,
      );
    }
    const rawResult = await client.callTool(ordersTool.name, {}, { idempotent: true });
    const payload = extractStructuredPayload(rawResult);
    const rawOrders = (
      Array.isArray(payload.orders)
        ? payload.orders
        : Array.isArray(payload.items)
          ? payload.items
          : []
    ) as Record<string, unknown>[];
    return rawOrders.map((o) => normalizeZeptoOrderPayload(o));
  }

  async getOrderStatus(ctx: RetailerAdapterContext, externalOrderId: string): Promise<RetailerOrder> {
    const client = this.createClient(ctx);
    const tools = await this.ensureTools(ctx, client);
    const statusTool = selectToolForCapability(tools, "order_status");
    if (!statusTool) {
      const orders = await this.getOrders(ctx);
      const found = orders.find((o) => o.externalOrderId === externalOrderId || o.orderId === externalOrderId);
      if (!found) {
        throw new ZeptoIntegrationError("ORDER_FAILED", `Order ${externalOrderId} was not found.`, 404);
      }
      return found;
    }

    const args = buildToolArguments(
      statusTool,
      { orderId: externalOrderId },
      { orderId: ["order_id", "external_order_id", "id", "order_number"] },
    );
    const rawResult = await client.callTool(statusTool.name, args, { idempotent: true });
    return normalizeZeptoOrderPayload(extractStructuredPayload(rawResult), { externalOrderId });
  }
}
