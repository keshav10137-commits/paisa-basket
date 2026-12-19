import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearRateLimitBuckets } from "../../../lib/security/rate-limit";
import { clearMemoryPaymentsForTests } from "../../../lib/payment/service";

const { authenticatedClient } = vi.hoisted(() => ({
  authenticatedClient: vi.fn(),
}));

vi.mock("../../../lib/supabase/auth", () => ({ authenticatedClient }));

import { POST as create } from "./create-order/route";
import { POST as submit } from "./submit/route";
import { POST as razorpay } from "./razorpay/order/route";

const userA = "11111111-1111-4111-8111-111111111111";
const userB = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  authenticatedClient.mockReset();
  clearRateLimitBuckets();
  clearMemoryPaymentsForTests();
});

describe("online payment processing security & access control", () => {
  it("blocks unauthenticated callers on all payment endpoints (401)", async () => {
    authenticatedClient.mockResolvedValue({ status: "unauthorized" });

    expect(
      (
        await create(
          new Request("http://localhost/api/payment/create-order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ shopId: "shop-b", amountPaise: 33200 }),
          }),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await submit(
          new Request("http://localhost/api/payment/submit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId: "PB-1", transactionRef: "UTR123456" }),
          }),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await razorpay(
          new Request("http://localhost/api/payment/razorpay/order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amountPaise: 45000 }),
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("rejects cross-origin CSRF requests (403) and invalid/negative amounts (400)", async () => {
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userA } });

    const csrfRes = await create(
      new Request("http://localhost/api/payment/create-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://evil.attacker.example",
        },
        body: JSON.stringify({ shopId: "shop-b", amountPaise: 33200 }),
      }),
    );
    expect(csrfRes.status).toBe(403);

    const badAmountRes = await razorpay(
      new Request("http://localhost/api/payment/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountPaise: -500 }),
      }),
    );
    expect(badAmountRes.status).toBe(400);
  });

  it("creates order, enforces payment ownership against cross-user IDOR (403), and allows owner submit", async () => {
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userA } });

    const createRes = await create(
      new Request("http://localhost/api/payment/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopId: "zepto-richmond",
          shopName: "Zepto (Richmond Town)",
          amountPaise: 33200,
          items: [
            { productId: "rice", name: "Rice", quantity: 2000, pricePaise: 14000 },
            { productId: "oil", name: "Oil", quantity: 1000, pricePaise: 11000 },
          ],
        }),
      }),
    );
    expect(createRes.status).toBe(200);
    const createdBody = await createRes.json();
    expect(createdBody.order.orderId).toMatch(/^PB-\d{8}-[A-Z0-9]+$/);
    expect(createdBody.order.userId).toBe(userA);

    // Cross-user IDOR attempt by userB must be blocked with 403
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userB } });
    const idorRes = await submit(
      new Request("http://localhost/api/payment/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: createdBody.order.orderId,
          paymentMethod: "paytm",
          transactionRef: "PTM_ATTACK_999",
        }),
      }),
    );
    expect(idorRes.status).toBe(403);

    // Owner userA can submit payment details
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userA } });
    const submitRes = await submit(
      new Request("http://localhost/api/payment/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: createdBody.order.orderId,
          paymentMethod: "paytm",
          transactionRef: "PTM1234567890",
          customerName: "Keshav",
        }),
      }),
    );
    expect(submitRes.status).toBe(200);
    const receiptBody = await submitRes.json();
    expect(receiptBody.success).toBe(true);
    expect(receiptBody.receipt.orderId).toBe(createdBody.order.orderId);
  });

  it("creates a Razorpay gateway order for authenticated user", async () => {
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userA } });
    const res = await razorpay(
      new Request("http://localhost/api/payment/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountPaise: 45000 }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.orderId).toContain("order_rzp_");
    expect(body.amount).toBe(45000);
  });
});
