import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticatedClient } from "../../../../lib/supabase/auth";
import { getMerchantPayments } from "../../../../lib/payment/service";
import { GET } from "./route";
import { POST } from "./verify/route";

vi.mock("../../../../lib/supabase/auth", () => ({ authenticatedClient: vi.fn() }));
vi.mock("../../../../lib/payment/service", () => ({ getMerchantPayments: vi.fn() }));

type AuthResult = Awaited<ReturnType<typeof authenticatedClient>>;

function signedIn(from: (table: string) => unknown): AuthResult {
  return { status: "ok", user: { id: "user-a" }, supabase: { from } } as unknown as AuthResult;
}

describe("merchant payment access", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects unauthenticated listing and review", async () => {
    vi.mocked(authenticatedClient).mockResolvedValue({ status: "unauthorized" });
    expect((await GET(new Request("http://localhost/api/merchant/payments"))).status).toBe(401);
    expect((await POST(new Request("http://localhost/api/merchant/payments/verify", {
      method: "POST", body: JSON.stringify({ orderId: "order-1", action: "verify" }),
    }))).status).toBe(401);
    expect(getMerchantPayments).not.toHaveBeenCalled();
  });

  it("does not list a different merchant's shop", async () => {
    vi.mocked(authenticatedClient).mockResolvedValue(signedIn(() => ({
      select: () => ({ eq: async () => ({ data: [{ shop_id: "shop-a" }], error: null }) }),
    })));
    const response = await GET(new Request("http://localhost/api/merchant/payments?shopId=shop-b"));
    expect(response.status).toBe(403);
    expect(getMerchantPayments).not.toHaveBeenCalled();
  });

  it("does not let a merchant review another shop's payment", async () => {
    const update = vi.fn();
    vi.mocked(authenticatedClient).mockResolvedValue(signedIn(table => {
      if (table === "customer_payments") return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({
          data: { order_id: "order-1", shop_id: "shop-b", status: "pending" }, error: null,
        }) }) }), update,
      };
      return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) };
    }));
    const response = await POST(new Request("http://localhost/api/merchant/payments/verify", {
      method: "POST", body: JSON.stringify({ orderId: "order-1", action: "verify" }),
    }));
    expect(response.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });
});
