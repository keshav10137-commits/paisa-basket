import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { clearRateLimitBuckets } from "../../../lib/security/rate-limit";

const { authenticatedClient, getValidatedCart, deliverOutboxById, captureServerEvent } = vi.hoisted(() => ({
  authenticatedClient: vi.fn(),
  getValidatedCart: vi.fn(),
  deliverOutboxById: vi.fn(),
  captureServerEvent: vi.fn().mockResolvedValue(true),
}));

vi.mock("../../../lib/supabase/auth", () => ({ authenticatedClient }));
vi.mock("../../../lib/cart/service", () => ({ getValidatedCart }));
vi.mock("../../../lib/analytics/server", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/analytics/server")>("../../../lib/analytics/server");
  return { ...actual, captureServerEvent };
});
vi.mock("../../../lib/email/resend", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/email/resend")>("../../../lib/email/resend");
  return {
    ...actual,
    deliverOutboxById,
  };
});

import { POST } from "./route";

const userId = "11111111-1111-4111-8111-111111111111";
const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const validCheckoutBody = {
  confirmed: true,
  idempotencyKey: "idem-checkout-12345",
  paymentMethod: "upi",
  upiOfferEligible: true,
  customerName: "Keshav G",
  customerEmail: "keshav@example.com",
  customerPhone: "9876543210",
  deliveryAddress: {
    line1: "42 MG Road, Ashok Nagar",
    city: "Bengaluru",
    pincode: "560001",
  },
};

const validCartSummary = {
  cartId: "cart-1",
  retailerId: "shop-b",
  retailerName: "Zepto (Richmond Town)",
  shop: { id: "shop-b", name: "Zepto (Richmond Town)", deliveryFeePaise: 3500 },
  paymentMethod: "upi",
  upiOfferEligible: true,
  items: [
    {
      productId: "rice",
      offerId: "b-rice",
      productName: "Rice",
      unit: "g",
      packageQuantity: 2000,
      quantity: 1,
      savedUnitPricePaise: 11000,
      currentUnitPricePaise: 11000,
      lineTotalPaise: 11000,
      priceChanged: false,
      available: true,
      availabilityStatus: "available",
      issue: null,
      imageUrl: "data:image/svg+xml;utf8,test",
    },
  ],
  itemCount: 1,
  totalUnits: 1,
  subtotalPaise: 32200,
  discountPaise: 2500,
  appliedDiscountId: "b-upi-25",
  discountDescription: "UPI instant discount",
  deliveryFeePaise: 3500,
  finalTotalPaise: 33200,
  minimumOrderPaise: 0,
  minimumOrderMet: true,
  minimumOrderShortfallPaise: 0,
  hasPriceChanges: false,
  hasUnavailableItems: false,
  canCheckout: true,
  warnings: [],
  validatedAt: "2026-12-18T10:00:00Z",
};

function makeCheckoutSupabaseMock(opts?: { existingOrder?: { id: string; order_number: string } | null }) {
  const orderRow = {
    id: orderId,
    order_number: "PBO-20261218-TEST01",
    user_id: userId,
    idempotency_key: validCheckoutBody.idempotencyKey,
    retailer_id: "shop-b",
    retailer_name: "Zepto (Richmond Town)",
    status: "pending_confirmation",
    payment_method: "upi",
    payment_status: "pending",
    payment_reference: null,
    subtotal_paise: 32200,
    discount_paise: 2500,
    delivery_fee_paise: 3500,
    total_paise: 33200,
    applied_discount_id: "b-upi-25",
    customer_name: "Keshav G",
    customer_email: "keshav@example.com",
    customer_phone: "9876543210",
    delivery_address: validCheckoutBody.deliveryAddress,
    notes: null,
    confirmed_by_user_at: "2026-12-18T10:00:00Z",
    cancelled_at: null,
    cancellation_reason: null,
    created_at: "2026-12-18T10:00:00Z",
    updated_at: "2026-12-18T10:00:00Z",
  };

  return {
    rpc: vi.fn(async () => ({
      data: { orderId, orderNumber: orderRow.order_number, status: orderRow.status, outboxId: "outbox-1" },
      error: null,
    })),
    from: vi.fn((table: string) => {
      if (table === "grocery_orders") {
        return {
          select: () => {
            const chain = {
              eq: vi.fn().mockReturnThis(),
              maybeSingle: vi.fn(async () => {
                // First lookup is by idempotency_key; subsequent detail lookup is by id
                const eqCalls = chain.eq.mock.calls;
                const byIdem = eqCalls.some((c: unknown[]) => c[0] === "idempotency_key");
                if (byIdem) return { data: opts?.existingOrder ?? null, error: null };
                return { data: orderRow, error: null };
              }),
            };
            return chain;
          },
        };
      }
      if (table === "grocery_order_items") {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                {
                  id: "oi-1",
                  order_id: orderId,
                  product_id: "rice",
                  offer_id: "b-rice",
                  product_name: "Rice",
                  unit: "g",
                  package_quantity: 2000,
                  quantity: 1,
                  unit_price_paise: 11000,
                  line_total_paise: 11000,
                  image_url: null,
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "grocery_order_status_history") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [{ id: "h-1", order_id: orderId, status: "pending_confirmation", note: "Created", recorded_at: "2026-12-18T10:00:00Z" }],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "email_outbox") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [],
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    }),
  };
}

beforeEach(() => {
  clearRateLimitBuckets();
  authenticatedClient.mockReset();
  getValidatedCart.mockReset();
  deliverOutboxById.mockReset();
});

describe("POST /api/checkout", () => {
  it("rejects unauthorized checkout with 401", async () => {
    authenticatedClient.mockResolvedValue({ status: "unauthorized" });
    const res = await POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        body: JSON.stringify(validCheckoutBody),
      }) as unknown as NextRequest,
    );
    expect(res.status).toBe(401);
  });

  it("requires explicit customer confirmation", async () => {
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase: makeCheckoutSupabaseMock() });
    const res = await POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        body: JSON.stringify({ ...validCheckoutBody, confirmed: false }),
      }) as unknown as NextRequest,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("CONFIRMATION_REQUIRED");
  });

  it("rejects duplicate order submission with 409", async () => {
    authenticatedClient.mockResolvedValue({
      status: "ok",
      user: { id: userId },
      supabase: makeCheckoutSupabaseMock({ existingOrder: { id: orderId, order_number: "PBO-20261218-TEST01" } }),
    });
    const res = await POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        body: JSON.stringify(validCheckoutBody),
      }) as unknown as NextRequest,
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("DUPLICATE_ORDER");
  });

  it("rejects checkout when cart contains unavailable or out-of-stock items", async () => {
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase: makeCheckoutSupabaseMock() });
    getValidatedCart.mockResolvedValue({ ...validCartSummary, hasUnavailableItems: true, canCheckout: false });
    const res = await POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        body: JSON.stringify(validCheckoutBody),
      }) as unknown as NextRequest,
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("ITEMS_UNAVAILABLE");
  });

  it("creates order atomically and preserves order even if email delivery fails", async () => {
    const supabase = makeCheckoutSupabaseMock();
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase });
    getValidatedCart.mockResolvedValue(validCartSummary);
    deliverOutboxById.mockResolvedValue({
      id: "outbox-1",
      orderId,
      emailType: "order_confirmation",
      idempotencyKey: `order_confirmation:${orderId}`,
      recipientEmail: "keshav@example.com",
      subject: "Order Confirmed",
      payload: {},
      status: "failed",
      attempts: 1,
      maxAttempts: 3,
      providerMessageId: null,
      lastError: "Resend temporary error",
      nextRetryAt: "2026-12-18T10:00:30Z",
      sentAt: null,
      createdAt: "2026-12-18T10:00:00Z",
      updatedAt: "2026-12-18T10:00:00Z",
    });

    const res = await POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        body: JSON.stringify(validCheckoutBody),
      }) as unknown as NextRequest,
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.order.orderNumber).toBe("PBO-20261218-TEST01");
    expect(body.order.totalPaise).toBe(33200);
    expect(body.emailDelivery.status).toBe("failed");
    expect(supabase.rpc).toHaveBeenCalledWith(
      "place_grocery_order_tx",
      expect.objectContaining({
        p_total_paise: 33200,
        p_subtotal_paise: 32200,
        p_discount_paise: 2500,
        p_delivery_fee_paise: 3500,
      }),
    );
  });

  it("blocks checkout with 422 when the retailer minimum order requirement is not met", async () => {
    const supabase = makeCheckoutSupabaseMock();
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase });
    getValidatedCart.mockResolvedValue({
      ...validCartSummary,
      retailerId: "shop-c",
      retailerName: "Reliance Smart",
      subtotalPaise: 12000,
      discountPaise: 0,
      deliveryFeePaise: 2000,
      finalTotalPaise: 14000,
      minimumOrderPaise: 19900,
      minimumOrderMet: false,
      minimumOrderShortfallPaise: 7900,
      canCheckout: false,
    });

    const req = new Request("http://localhost/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validCheckoutBody,
        idempotencyKey: "idem-min-order-12345",
      }),
    }) as unknown as NextRequest;

    const res = await POST(req);
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error.code).toBe("MINIMUM_ORDER_NOT_MET");
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(deliverOutboxById).not.toHaveBeenCalled();
  });

  it("enforces checkout rate limiting (429) after repeated requests", async () => {
    const supabase = makeCheckoutSupabaseMock();
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase });
    getValidatedCart.mockResolvedValue(validCartSummary);
    deliverOutboxById.mockResolvedValue({ id: "outbox-1", status: "sent" });

    let lastRes: Response | null = null;
    for (let i = 0; i < 11; i++) {
      const req = new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...validCheckoutBody,
          idempotencyKey: `idem-rate-limit-${i}-12345`,
        }),
      }) as unknown as NextRequest;
      lastRes = await POST(req);
      if (i < 10) {
        expect(lastRes.status).toBe(201);
      }
    }

    expect(lastRes?.status).toBe(429);
    const json = await lastRes?.json();
    expect(json.error.code).toBe("RATE_LIMITED");
  });

  it("emits idempotent server-confirmed checkout_completed and order_created events only with analytics consent", async () => {
    captureServerEvent.mockClear();
    const supabase = makeCheckoutSupabaseMock();
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: userId }, supabase });
    getValidatedCart.mockResolvedValue(validCartSummary);
    deliverOutboxById.mockResolvedValue({ id: "outbox-1", status: "sent" });

    // Without consent header -> no server analytics captured
    const reqNoConsent = new Request("http://localhost/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...validCheckoutBody, idempotencyKey: "idem-no-consent-12345" }),
    }) as unknown as NextRequest;
    expect((await POST(reqNoConsent)).status).toBe(201);
    expect(captureServerEvent).not.toHaveBeenCalled();

    // With consent header -> emits checkout_completed + order_created with stable insertIds
    const reqConsent = new Request("http://localhost/api/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-analytics-consent": "granted",
      },
      body: JSON.stringify({ ...validCheckoutBody, idempotencyKey: "idem-with-consent-12345" }),
    }) as unknown as NextRequest;
    expect((await POST(reqConsent)).status).toBe(201);
    expect(captureServerEvent).toHaveBeenCalledTimes(2);
    expect(captureServerEvent).toHaveBeenCalledWith(
      "checkout_completed",
      expect.objectContaining({ order_id: orderId, retailer_id: "shop-b", source: "server" }),
      expect.objectContaining({ distinctId: userId, insertId: `checkout_completed:${orderId}`, consentGranted: true }),
    );
    expect(captureServerEvent).toHaveBeenCalledWith(
      "order_created",
      expect.objectContaining({ order_id: orderId, retailer_id: "shop-b", source: "server" }),
      expect.objectContaining({ distinctId: userId, insertId: `order_created:${orderId}`, consentGranted: true }),
    );
  });
});
