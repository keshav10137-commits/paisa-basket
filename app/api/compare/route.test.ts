import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { demoCatalog, demoRequest } from "../../../lib/demo-data";

vi.mock("../../../lib/supabase/pilot-catalog", () => ({
  loadComparisonCatalog: vi.fn(async () => ({
    catalog: demoCatalog, priceSource: "sample-unverified",
    pilotPriceSources: [], pilotShopUpdatedAt: null,
  })),
}));

const post = (body: string) => POST(new Request("http://localhost/api/compare", { method: "POST", headers: { "Content-Type": "application/json" }, body }));

describe("POST /api/compare", () => {
  it("returns the frozen response shape and paise totals", async () => {
    const response = await post(JSON.stringify(demoRequest));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.currency).toBe("INR");
    expect(body.priceSource).toBe("sample-unverified");
    expect(body.cheapestPayableNow.payableNowPaise).toBe(33200);
    expect(body.explanation).toBeNull();
    expect(body.products.map((p: { id: string }) => p.id).sort()).toEqual(["milk", "oil", "rice"]);
    expect(body.offers.length).toBeLessThan(demoCatalog.offers.length);
  });

  it("returns 400 for malformed JSON and duplicate items", async () => {
    expect((await post("{" )).status).toBe(400);
    const duplicate = await post(JSON.stringify({ ...demoRequest, items: [demoRequest.items[0], demoRequest.items[0]] }));
    expect(duplicate.status).toBe(400);
    expect((await duplicate.json()).error.code).toBe("INVALID_REQUEST");
  });

  it("returns 422 for an unfulfillable item", async () => {
    const response = await post(JSON.stringify({ items: [{ productId: "unknown", requiredQuantity: 1000 }], paymentMethod: "upi" }));
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("UNFULFILLABLE_BASKET");
  });
});
