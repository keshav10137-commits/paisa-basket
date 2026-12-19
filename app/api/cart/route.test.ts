import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { demoCatalog } from "../../../lib/demo-data";

const { authenticatedClient, loadComparisonCatalog } = vi.hoisted(() => ({
  authenticatedClient: vi.fn(),
  loadComparisonCatalog: vi.fn(async () => ({
    catalog: demoCatalog,
    priceSource: "sample-unverified" as const,
    pilotPriceSources: [],
    pilotShopUpdatedAt: null,
  })),
}));

vi.mock("../../../lib/supabase/auth", () => ({ authenticatedClient }));
vi.mock("../../../lib/supabase/pilot-catalog", () => ({ loadComparisonCatalog }));

import { DELETE, GET, PATCH, POST } from "./route";

const userId = "11111111-1111-4111-8111-111111111111";

function makeSupabaseMock(initialState?: {
  cart?: { id: string; user_id: string; retailer_id: string; retailer_name: string } | null;
  items?: Array<{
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
  }>;
}) {
  let cart = initialState?.cart ?? null;
  let items = [...(initialState?.items ?? [])];

  const from = vi.fn((table: string) => {
    if (table === "grocery_carts") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: cart, error: null }),
          }),
        }),
        insert: (row: { user_id: string; retailer_id: string; retailer_name: string }) => {
          cart = { id: "cart-uuid-1", ...row };
          return {
            select: () => ({
              single: async () => ({ data: { id: cart!.id }, error: null }),
            }),
          };
        },
        delete: () => ({
          eq: () => ({
            eq: async () => {
              cart = null;
              items = [];
              return { error: null };
            },
          }),
        }),
      };
    }

    if (table === "grocery_cart_items") {
      return {
        select: () => ({
          eq: () => ({
            order: async () => ({ data: items, error: null }),
          }),
        }),
        insert: async (rows: typeof items | typeof items[number]) => {
          const list = Array.isArray(rows) ? rows : [rows];
          for (const r of list) {
            items.push({ ...r, id: `item-${items.length + 1}` });
          }
          return { error: null };
        },
        update: (patch: Partial<typeof items[number]>) => ({
          eq: (_col: string, id: string) => ({
            eq: async () => {
              items = items.map((it) => (it.id === id ? { ...it, ...patch } : it));
              return { error: null };
            },
          }),
        }),
        delete: () => ({
          eq: (_col: string, id: string) => ({
            eq: async () => {
              items = items.filter((it) => it.id !== id);
              return { error: null };
            },
          }),
        }),
      };
    }
    throw new Error(`Unexpected table ${table}`);
  });

  return { from, getState: () => ({ cart, items }) };
}

beforeEach(() => {
  authenticatedClient.mockReset();
  loadComparisonCatalog.mockClear();
});

describe("grocery cart API routes", () => {
  it("rejects unauthenticated requests with 401", async () => {
    authenticatedClient.mockResolvedValue({ status: "unauthorized" });
    const req = new Request("http://localhost/api/cart") as unknown as NextRequest;
    expect((await GET(req)).status).toBe(401);
    expect(
      (
        await POST(
          new Request("http://localhost/api/cart", {
            method: "POST",
            body: JSON.stringify({ offerId: "b-rice", quantity: 1 }),
          }) as unknown as NextRequest,
        )
      ).status,
    ).toBe(401);
  });

  it("creates a cart, adds items, updates quantities, and deletes items", async () => {
    const supabase = makeSupabaseMock();
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase });

    const addRes = await POST(
      new Request("http://localhost/api/cart", {
        method: "POST",
        body: JSON.stringify({ offerId: "b-rice", quantity: 2 }),
      }) as unknown as NextRequest,
    );
    expect(addRes.status).toBe(200);
    const added = await addRes.json();
    expect(added.cart.retailerId).toBe("shop-b");
    expect(added.cart.items).toHaveLength(1);
    expect(added.cart.items[0].quantity).toBe(2);
    expect(added.cart.subtotalPaise).toBe(22000);

    const patchRes = await PATCH(
      new Request("http://localhost/api/cart", {
        method: "PATCH",
        body: JSON.stringify({ offerId: "b-rice", quantity: 1 }),
      }) as unknown as NextRequest,
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.cart.items[0].quantity).toBe(1);
    expect(patched.cart.subtotalPaise).toBe(11000);

    const delRes = await DELETE(
      {
        nextUrl: new URL("http://localhost/api/cart?offerId=b-rice"),
      } as unknown as NextRequest,
    );
    expect(delRes.status).toBe(200);
    const deleted = await delRes.json();
    expect(deleted.cart.items).toHaveLength(0);
    expect(deleted.cart.retailerId).toBeNull();
  });

  it("rejects adding an item from a different retailer with 409 unless replaceCart is true", async () => {
    const supabase = makeSupabaseMock({
      cart: { id: "cart-uuid-1", user_id: userId, retailer_id: "shop-b", retailer_name: "Zepto (Richmond Town)" },
      items: [
        {
          id: "item-1",
          cart_id: "cart-uuid-1",
          product_id: "rice",
          offer_id: "b-rice",
          product_name: "Rice",
          unit: "g",
          package_quantity: 2000,
          quantity: 1,
          saved_unit_price_paise: 11000,
          image_url: null,
        },
      ],
    });
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase });

    const conflictRes = await POST(
      new Request("http://localhost/api/cart", {
        method: "POST",
        body: JSON.stringify({ offerId: "a-rice", quantity: 1 }),
      }) as unknown as NextRequest,
    );
    expect(conflictRes.status).toBe(409);
    expect((await conflictRes.json()).error.code).toBe("SINGLE_RETAILER_CONFLICT");

    const replaceRes = await POST(
      new Request("http://localhost/api/cart", {
        method: "POST",
        body: JSON.stringify({ offerId: "a-rice", quantity: 1, replaceCart: true }),
      }) as unknown as NextRequest,
    );
    expect(replaceRes.status).toBe(200);
    const replaced = await replaceRes.json();
    expect(replaced.cart.retailerId).toBe("shop-a");
    expect(replaced.cart.items).toHaveLength(1);
    expect(replaced.cart.items[0].offerId).toBe("a-rice");
  });
});
