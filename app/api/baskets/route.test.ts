import { beforeEach, describe, expect, it, vi } from "vitest";

const { authenticatedClient } = vi.hoisted(() => ({ authenticatedClient: vi.fn() }));
vi.mock("../../../lib/supabase/auth", () => ({ authenticatedClient }));

import { GET as list, POST as save } from "./route";
import { GET as readOne } from "./[id]/route";

const owner = "11111111-1111-4111-8111-111111111111";
const otherBasket = "22222222-2222-4222-8222-222222222222";

beforeEach(() => authenticatedClient.mockReset());

describe("saved basket access", () => {
  it("denies list, save, and direct reads without a verified user", async () => {
    authenticatedClient.mockResolvedValue({ status: "unauthorized" });
    expect((await list()).status).toBe(401);
    expect((await save(new Request("http://localhost/api/baskets", { method: "POST", body: "{}" }))).status).toBe(401);
    expect((await readOne(new Request("http://localhost/api/baskets/" + otherBasket), { params: Promise.resolve({ id: otherBasket }) })).status).toBe(401);
  });

  it("filters a direct basket read by both ID and verified owner", async () => {
    const filters: Record<string, string> = {};
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn((field: string, value: string) => { filters[field] = value; return query; }),
      maybeSingle: vi.fn(async () => ({
        data: filters.id === otherBasket && filters.user_id === owner ? null : { id: otherBasket, name: "Someone else's basket" },
        error: null,
      })),
    };
    const from = vi.fn().mockReturnValue(query);
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: owner }, supabase: { from } });
    const response = await readOne(new Request("http://localhost/api/baskets/" + otherBasket), { params: Promise.resolve({ id: otherBasket }) });
    expect(response.status).toBe(404);
    expect(filters).toEqual({ id: otherBasket, user_id: owner });
  });

  it("writes the verified user ID rather than accepting an owner from the request", async () => {
    const insertBasket = vi.fn().mockReturnThis();
    const select = vi.fn().mockReturnThis();
    const single = vi.fn().mockResolvedValue({ data: { id: otherBasket }, error: null });
    const insertItems = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn((table: string) => table === "baskets"
      ? { insert: insertBasket, select, single }
      : { insert: insertItems });
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: owner }, supabase: { from } });
    const response = await save(new Request("http://localhost/api/baskets", {
      method: "POST",
      body: JSON.stringify({ name: "Demo", items: [{ productId: "rice", requiredQuantity: 2000 }], paymentMethod: "upi", upiOfferEligible: true, budgetPaise: null, user_id: "attacker-choice" }),
    }));
    expect(response.status).toBe(201);
    expect(insertBasket).toHaveBeenCalledWith(expect.objectContaining({ user_id: owner }));
    expect(insertItems).toHaveBeenCalledWith([{ basket_id: otherBasket, product_id: "rice", required_quantity: 2000 }]);
  });
});
