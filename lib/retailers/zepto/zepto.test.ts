import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compareRetailerProduct, parsePackQuantity } from "../normalize";
import { ZeptoMcpAdapter } from "./adapter";
import { decryptSecret, encryptSecret, generatePkcePair } from "./crypto";
import { ZeptoIntegrationError } from "./errors";
import { buildZeptoAuthorizationUrl, isRedirectUriDocumented } from "./oauth";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const SAMPLE_TOOLS = [
  {
    name: "search_catalog",
    description: "Search live Zepto products",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        category: { type: "string" },
        page: { type: "number" },
      },
    },
  },
  {
    name: "lookup_product",
    description: "Get product details",
    inputSchema: {
      type: "object",
      properties: { product_id: { type: "string" } },
    },
  },
  {
    name: "get_cart",
    description: "Retrieve Zepto cart contents",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "add_to_cart",
    description: "Add item to Zepto cart",
    inputSchema: {
      type: "object",
      properties: { product_id: { type: "string" }, quantity: { type: "number" } },
    },
  },
  {
    name: "update_cart_item",
    description: "Update Zepto cart item quantity",
    inputSchema: {
      type: "object",
      properties: { product_id: { type: "string" }, quantity: { type: "number" } },
    },
  },
  {
    name: "remove_from_cart",
    description: "Remove item from Zepto cart",
    inputSchema: {
      type: "object",
      properties: { product_id: { type: "string" } },
    },
  },
  {
    name: "place_order",
    description: "Place a Zepto order",
    inputSchema: {
      type: "object",
      properties: {
        payment_method: { type: "string" },
        idempotency_key: { type: "string" },
        confirmed: { type: "boolean" },
      },
    },
  },
];

function jsonRpcOk(id: number, result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Mcp-Session-Id": "sess-1" },
  });
}

describe("Zepto crypto & OAuth helpers", () => {
  const prevKey = process.env.ZEPTO_TOKEN_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.ZEPTO_TOKEN_ENCRYPTION_KEY = TEST_KEY;
  });

  afterEach(() => {
    process.env.ZEPTO_TOKEN_ENCRYPTION_KEY = prevKey;
    vi.restoreAllMocks();
  });

  it("encrypts and decrypts OAuth tokens at rest and detects tampering", () => {
    const encrypted = encryptSecret("zepto_secret_access_token_123");
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain("zepto_secret_access_token_123");
    expect(decryptSecret(encrypted)).toBe("zepto_secret_access_token_123");

    const tampered = `${encrypted.slice(0, -2)}AA`;
    expect(() => decryptSecret(tampered)).toThrowError(ZeptoIntegrationError);
  });

  it("generates S256 PKCE pairs and builds official Zepto authorize URL", () => {
    const pkce = generatePkcePair();
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(pkce.codeChallenge.length).toBeGreaterThanOrEqual(43);

    const url = buildZeptoAuthorizationUrl({
      metadata: {
        issuer: "https://auth.zepto.co.in",
        authorization_endpoint: "https://auth.zepto.co.in/authorize",
        token_endpoint: "https://auth.zepto.co.in/token",
      },
      clientId: "client-123",
      redirectUri: "http://localhost/callback",
      state: "state-xyz",
      codeChallenge: pkce.codeChallenge,
    });
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://auth.zepto.co.in");
    expect(parsed.pathname).toBe("/authorize");
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("resource")).toBe("https://mcp.zepto.co.in");
    expect(isRedirectUriDocumented("http://localhost/callback")).toBe(true);
    expect(isRedirectUriDocumented("https://paisabasket.vercel.app/api/retailers/zepto/callback")).toBe(false);
  });
});

describe("Product normalization & cross-retailer price comparison", () => {
  it("parses Indian pack sizes and compares Aashirvaad Atta 5 kg across retailers", () => {
    expect(parsePackQuantity("Aashirvaad Superior MP Chakki Atta (5 kg)")).toMatchObject({
      quantity: 5000,
      unit: "g",
    });

    const comparison = compareRetailerProduct({
      productId: "zep-atta-5kg",
      retailerProductId: "zep-atta-5kg",
      productName: "Aashirvaad Superior MP Chakki Atta (5kg)",
      brand: "Aashirvaad",
      category: "Atta, Flours & Grains",
      quantity: 5000,
      unit: "g",
      unitPricePaise: 5100,
      totalPricePaise: 25500,
      retailer: "zepto",
      retailerName: "Zepto",
      imageUrl: null,
      available: true,
      priceStatus: "live",
      lastVerifiedAt: "2026-12-13T05:00:00Z",
    });

    expect(comparison.offers.length).toBeGreaterThan(1);
    expect(comparison.offers.some((o) => o.retailer.includes("Zepto (Live MCP)"))).toBe(true);
    expect(comparison.cheapestAvailable).not.toBeNull();
    // Conditional discount is never subtracted unconditionally when threshold is unmet
    for (const offer of comparison.offers) {
      if (offer.conditionalDiscountRule) {
        expect(offer.totalPayableNowPaise).toBe(
          offer.itemPricePaise + offer.deliveryFeePaise + offer.platformFeePaise - offer.unconditionalDiscountPaise,
        );
      }
    }
  });
});

describe("ZeptoMcpAdapter mocked MCP protocol flows", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const ctx = {
    userId: "user-1",
    accessToken: "valid-token",
    refreshToken: "refresh-token",
  };

  it("discovers tools via SSE, searches live products, and retrieves product details", async () => {
    const sseToolsBody = `event: message\ndata: ${JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      result: { tools: SAMPLE_TOOLS },
    })}\n\n`;

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26", capabilities: {} }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(new Response(sseToolsBody, { status: 200, headers: { "Content-Type": "text/event-stream" } }))
      .mockResolvedValueOnce(
        jsonRpcOk(3, {
          structuredContent: {
            products: [
              {
                id: "z-atta-5kg",
                name: "Aashirvaad Superior MP Chakki Atta 5 kg",
                price: 259,
                mrp: 310,
                available: true,
                imageUrl: "https://cdn.zeptonow.com/atta.png",
              },
              {
                id: "z-milk-1l",
                name: "Amul Taaza Milk 1 L",
                price: 54,
                available: false,
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26", capabilities: {} }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(
        jsonRpcOk(2, {
          structuredContent: {
            id: "z-atta-5kg",
            name: "Aashirvaad Superior MP Chakki Atta 5 kg",
            price: 259,
            available: true,
          },
        }),
      );

    const adapter = new ZeptoMcpAdapter();
    const search = await adapter.searchProducts(ctx, { query: "Aashirvaad Atta 5 kg", page: 1 });
    expect(search.products).toHaveLength(2);
    expect(search.products[0]).toMatchObject({
      retailerProductId: "z-atta-5kg",
      totalPricePaise: 25900,
      available: true,
      priceStatus: "live",
    });
    expect(search.products[1]).toMatchObject({
      available: false,
      priceStatus: "unavailable",
    });

    const details = await adapter.getProductDetails(
      { ...ctx, discoveredTools: SAMPLE_TOOLS },
      "z-atta-5kg",
    );
    expect(details.totalPricePaise).toBe(25900);
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("manages Zepto cart (add, update, remove, get)", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26" }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(
        jsonRpcOk(2, {
          structuredContent: {
            cartId: "cart-1",
            items: [{ productId: "z-atta-5kg", name: "Atta 5 kg", quantity: 1, price: 259 }],
            deliveryFee: 25,
            platformFee: 5,
            total: 289,
          },
        }),
      )
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26" }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(
        jsonRpcOk(2, {
          structuredContent: {
            cartId: "cart-1",
            items: [{ productId: "z-atta-5kg", name: "Atta 5 kg", quantity: 2, price: 259 }],
            deliveryFee: 0,
            total: 518,
          },
        }),
      )
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26" }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(
        jsonRpcOk(2, {
          structuredContent: { cartId: "cart-1", items: [], total: 0 },
        }),
      );

    const adapter = new ZeptoMcpAdapter();
    const withTools = { ...ctx, discoveredTools: SAMPLE_TOOLS };

    const added = await adapter.addToCart(withTools, "z-atta-5kg", 1);
    expect(added.totalPayablePaise).toBe(28900);
    expect(added.deliveryFeePaise).toBe(2500);
    expect(added.platformFeePaise).toBe(500);

    const updated = await adapter.updateCartItem(withTools, "z-atta-5kg", 2);
    expect(updated.items[0].quantity).toBe(2);
    expect(updated.totalPayablePaise).toBe(51800);

    const removed = await adapter.removeFromCart(withTools, "z-atta-5kg");
    expect(removed.items).toHaveLength(0);
  });

  it("enforces explicit confirmation and detects cart price changes before placing orders", async () => {
    const adapter = new ZeptoMcpAdapter();
    const withTools = { ...ctx, discoveredTools: SAMPLE_TOOLS };

    await expect(
      adapter.placeOrder(withTools, {
        confirmed: false,
        idempotencyKey: "idem-12345678",
        expectedTotalPaise: 28900,
        paymentMethod: "upi",
      }),
    ).rejects.toMatchObject({ code: "ORDER_CONFIRMATION_REQUIRED" });

    // Live cart returns 29900 while user confirmed 28900 -> PRICE_CHANGED
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26" }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(
        jsonRpcOk(2, {
          structuredContent: {
            items: [{ productId: "z-atta-5kg", name: "Atta 5 kg", quantity: 1, price: 299 }],
            total: 299,
          },
        }),
      );

    await expect(
      adapter.placeOrder(withTools, {
        confirmed: true,
        idempotencyKey: "idem-12345678",
        expectedTotalPaise: 28900,
        paymentMethod: "upi",
      }),
    ).rejects.toMatchObject({ code: "PRICE_CHANGED" });
  });

  it("handles expired auth (401) and unsupported tools safely", async () => {
    const adapter = new ZeptoMcpAdapter();

    // Unsupported tool when discoveredTools lacks checkout
    await expect(
      adapter.placeOrder(
        { ...ctx, discoveredTools: [SAMPLE_TOOLS[0]] },
        {
          confirmed: true,
          idempotencyKey: "idem-12345678",
          expectedTotalPaise: 28900,
          paymentMethod: "upi",
        },
      ),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_TOOL" });

    // 401 on MCP endpoint without client ID triggers AUTH_EXPIRED
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
    );
    await expect(
      adapter.getCart({ ...ctx, refreshToken: null, discoveredTools: SAMPLE_TOOLS }),
    ).rejects.toMatchObject({ code: "AUTH_EXPIRED" });
  });

  it("retries transient network failures on read-only calls and surfaces cause on persistent errors", async () => {
    const adapter = new ZeptoMcpAdapter();
    const withTools = { ...ctx, discoveredTools: SAMPLE_TOOLS };

    const socketReset = new TypeError("fetch failed", {
      cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }),
    });

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26" }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockRejectedValueOnce(socketReset)
      .mockResolvedValueOnce(
        jsonRpcOk(2, {
          structuredContent: {
            cartId: "cart-retry",
            items: [{ productId: "z-atta-5kg", name: "Atta 5 kg", quantity: 1, price: 259 }],
            total: 259,
          },
        }),
      );

    const cart = await adapter.getCart(withTools);
    expect(cart.items[0].retailerProductId).toBe("z-atta-5kg");
    expect(cart.totalPayablePaise).toBe(25900);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // Non-idempotent placeOrder must NOT retry post-send socket resets
    vi.restoreAllMocks();
    const orderFetch = vi
      .spyOn(globalThis, "fetch")
      // getCart check before checkout
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26" }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(
        jsonRpcOk(2, {
          structuredContent: {
            items: [{ productId: "z-atta-5kg", name: "Atta 5 kg", quantity: 1, price: 259 }],
            total: 259,
          },
        }),
      )
      // checkout client initialize + notifications/initialized + place_order failing post-send
      .mockResolvedValueOnce(jsonRpcOk(1, { protocolVersion: "2025-03-26" }))
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockRejectedValueOnce(socketReset);

    await expect(
      adapter.placeOrder(withTools, {
        confirmed: true,
        idempotencyKey: "idem-retry-guard-1",
        expectedTotalPaise: 25900,
        paymentMethod: "upi",
      }),
    ).rejects.toMatchObject({
      code: "UPSTREAM_ERROR",
      message: expect.stringContaining("UND_ERR_SOCKET: other side closed"),
    });
    expect(orderFetch).toHaveBeenCalledTimes(6);
  });
});
