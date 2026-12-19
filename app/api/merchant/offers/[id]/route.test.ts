import { beforeEach, describe, expect, it, vi } from "vitest";

const { authenticatedClient } = vi.hoisted(() => ({ authenticatedClient: vi.fn() }));
vi.mock("../../../../../lib/supabase/auth", () => ({ authenticatedClient }));
import { PATCH } from "./route";

const request = (body: unknown) => new Request("http://localhost/api/merchant/offers/pilot-rice-1kg", {
  method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const context = { params: Promise.resolve({ id: "pilot-rice-1kg" }) };

beforeEach(() => authenticatedClient.mockReset());

describe("merchant offer update", () => {
  it("requires a signed-in user", async () => {
    authenticatedClient.mockResolvedValue({ status: "unauthorized" });
    expect((await PATCH(request({ pricePaise: 100, inStock: true }), context)).status).toBe(401);
  });

  it("denies an unrelated user before any update", async () => {
    const update = vi.fn();
    const from = vi.fn((table: string) => table === "pilot_offers"
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "pilot-rice-1kg", shop_id: "pilot-local" }, error: null }) }) }), update }
      : { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) });
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: "unrelated" }, supabase: { from } });
    const response = await PATCH(request({ pricePaise: 100, inStock: true }), context);
    expect(response.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it("updates only allowed price and stock fields for an assigned merchant", async () => {
    const update = vi.fn(() => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "pilot-rice-1kg", price_paise: 100, in_stock: true, price_source: "merchant", observed_at: "2026-10-13T11:00:00Z" }, error: null }) }) }) }) }));
    const from = vi.fn((table: string) => table === "pilot_offers"
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "pilot-rice-1kg", shop_id: "pilot-local" }, error: null }) }) }), update }
      : { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { shop_id: "pilot-local" }, error: null }) }) }) }) });
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: "merchant" }, supabase: { from } });
    const response = await PATCH(request({ pricePaise: 100, inStock: true, price_source: "verified" }), context);
    expect(response.status).toBe(200);
    expect(update).toHaveBeenCalledWith({ price_paise: 100, in_stock: true });
  });
});
