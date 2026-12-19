import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockAuthState = vi.hoisted(() => ({
  status: "ok" as "ok" | "unauthorized" | "unconfigured",
  userId: "user-alice",
  ordersByKey: new Map<string, Record<string, unknown>>(),
  savedStates: new Map<string, Record<string, unknown>>(),
  connectionRow: null as Record<string, unknown> | null,
}));

vi.mock("../../../../lib/supabase/auth", () => ({
  authenticatedClient: vi.fn(async () => {
    if (mockAuthState.status !== "ok") return { status: mockAuthState.status };
    return {
      status: "ok" as const,
      user: { id: mockAuthState.userId, email: "alice@example.com" },
      supabase: {
        from: (table: string) => {
          if (table === "retailer_connections") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data:
                        mockAuthState.connectionRow?.user_id === mockAuthState.userId
                          ? mockAuthState.connectionRow
                          : null,
                      error: null,
                    }),
                  }),
                }),
              }),
              upsert: async (payload: Record<string, unknown>) => {
                mockAuthState.connectionRow = payload;
                return { error: null };
              },
            };
          }
          if (table === "retailer_oauth_states") {
            return {
              insert: async (payload: Record<string, unknown>) => {
                mockAuthState.savedStates.set(String(payload.state), payload);
                return { error: null };
              },
            };
          }
          if (table === "retailer_carts") {
            return {
              delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
              upsert: async () => ({ error: null }),
            };
          }
          if (table === "retailer_orders") {
            return {
              select: () => ({
                eq: (_c: string, uid: string) => ({
                  eq: () => ({
                    eq: (_c3: string, key: string) => ({
                      maybeSingle: async () => ({
                        data: mockAuthState.ordersByKey.get(`${uid}:${key}`) ?? null,
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          return {
            insert: async () => ({ error: null }),
            upsert: async () => ({ error: null }),
          };
        },
      },
    };
  }),
}));

import { encryptSecret } from "../../../../lib/retailers/zepto/crypto";
import { GET as getStatus } from "./status/route";
import { POST as postConnect } from "./connect/route";
import { POST as postCallback } from "./callback/route";
import { POST as postDisconnect } from "./disconnect/route";
import { GET as getSearch } from "./search/route";
import { POST as postOrders } from "./orders/route";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("Zepto MCP API routes security, OAuth, and idempotency", () => {
  const prevKey = process.env.ZEPTO_TOKEN_ENCRYPTION_KEY;
  const prevClientId = process.env.ZEPTO_OAUTH_CLIENT_ID;

  beforeEach(() => {
    process.env.ZEPTO_TOKEN_ENCRYPTION_KEY = TEST_KEY;
    process.env.ZEPTO_OAUTH_CLIENT_ID = "paisabasket-test-client";
    mockAuthState.status = "ok";
    mockAuthState.userId = "user-alice";
    mockAuthState.ordersByKey.clear();
    mockAuthState.savedStates.clear();
    mockAuthState.connectionRow = null;
  });

  afterEach(() => {
    process.env.ZEPTO_TOKEN_ENCRYPTION_KEY = prevKey;
    process.env.ZEPTO_OAUTH_CLIENT_ID = prevClientId;
    vi.restoreAllMocks();
  });

  it("blocks unauthenticated requests across status, connect, search, and orders", async () => {
    mockAuthState.status = "unauthorized";

    const statusRes = await getStatus(new NextRequest("http://localhost:3000/api/retailers/zepto/status"));
    expect(statusRes.status).toBe(401);

    const connectRes = await postConnect(new NextRequest("http://localhost:3000/api/retailers/zepto/connect", { method: "POST" }));
    expect(connectRes.status).toBe(401);

    const searchRes = await getSearch(new NextRequest("http://localhost:3000/api/retailers/zepto/search?q=milk"));
    expect(searchRes.status).toBe(401);

    const orderRes = await postOrders(
      new NextRequest("http://localhost:3000/api/retailers/zepto/orders", {
        method: "POST",
        body: JSON.stringify({ confirmed: true, idempotencyKey: "idem-12345678", expectedTotalPaise: 100 }),
      }),
    );
    expect(orderRes.status).toBe(401);
  });

  it("enforces user-level isolation so user-bob cannot read user-alice's Zepto connection", async () => {
    mockAuthState.connectionRow = {
      id: "conn-1",
      user_id: "user-alice",
      status: "connected",
      encrypted_access_token: encryptSecret("alice-secret-token"),
      scopes: ["tools:read"],
      discovered_tools: [],
    };

    mockAuthState.userId = "user-bob";
    const bobStatus = await (await getStatus(new NextRequest("http://localhost:3000/api/retailers/zepto/status"))).json();
    expect(bobStatus.connected).toBe(false);
    expect(bobStatus.status).toBe("disconnected");
  });

  it("initiates official Zepto OAuth PKCE connect and supports disconnect", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          authorization_servers: ["https://auth.zepto.co.in"],
        }),
        { status: 200 },
      ),
    ).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          issuer: "https://auth.zepto.co.in",
          authorization_endpoint: "https://auth.zepto.co.in/authorize",
          token_endpoint: "https://auth.zepto.co.in/token",
        }),
        { status: 200 },
      ),
    );

    const connectRes = await postConnect(
      new NextRequest("http://localhost:3000/api/retailers/zepto/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ next: "/zepto" }),
      }),
    );
    expect(connectRes.status).toBe(200);
    const connectJson = await connectRes.json();
    expect(connectJson.authorizeUrl).toContain("https://auth.zepto.co.in/authorize");
    expect(mockAuthState.savedStates.size).toBe(1);

    const discRes = await postDisconnect();
    expect(discRes.status).toBe(200);
    expect(mockAuthState.connectionRow?.status).toBe("disconnected");
  });

  it("prevents duplicate order submissions via idempotency key", async () => {
    mockAuthState.connectionRow = {
      id: "conn-1",
      user_id: "user-alice",
      status: "connected",
      encrypted_access_token: encryptSecret("alice-secret-token"),
      scopes: ["tools:read", "tools:write"],
      discovered_tools: [{ name: "place_order" }],
    };
    mockAuthState.ordersByKey.set("user-alice:idem-duplicate-999", {
      id: "ord-uuid-1",
      external_order_id: "ZEP-999",
      status: "placed",
      confirmed_total_paise: 28900,
      payment_method: "upi",
      items: [],
      created_at: "2026-12-13T05:00:00Z",
      updated_at: "2026-12-13T05:00:00Z",
    });

    const dupRes = await postOrders(
      new NextRequest("http://localhost:3000/api/retailers/zepto/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmed: true,
          idempotencyKey: "idem-duplicate-999",
          expectedTotalPaise: 28900,
          paymentMethod: "upi",
        }),
      }),
    );
    expect(dupRes.status).toBe(409);
    const dupJson = await dupRes.json();
    expect(dupJson.error.code).toBe("DUPLICATE_ORDER");
  });

  it("supports assisted_localhost OAuth mode using Zepto allowlisted http://localhost/callback and validates callback POST", async () => {
    const res = await postConnect(
      new NextRequest("https://paisabasket.vercel.app/api/retailers/zepto/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ next: "/zepto", mode: "assisted_localhost" }),
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.assistedLocalhost).toBe(true);
    expect(json.redirectUri).toBe("http://localhost/callback");
    expect(json.authorizeUrl).toContain("redirect_uri=http%3A%2F%2Flocalhost%2Fcallback");

    const badCallback = await postCallback(
      new NextRequest("https://paisabasket.vercel.app/api/retailers/zepto/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callbackUrl: "not-a-valid-url" }),
      }),
    );
    expect(badCallback.status).toBe(400);
    const badJson = await badCallback.json();
    expect(badJson.error.code).toBe("AUTH_FAILED");
  });
});
