import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const { authenticatedClient, deliverOutboxById, processOutboxRecord } = vi.hoisted(() => ({
  authenticatedClient: vi.fn(),
  deliverOutboxById: vi.fn(),
  processOutboxRecord: vi.fn(),
}));

vi.mock("../../../lib/supabase/auth", () => ({ authenticatedClient }));
vi.mock("../../../lib/email/resend", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/email/resend")>("../../../lib/email/resend");
  return { ...actual, deliverOutboxById, processOutboxRecord };
});

import { GET as listOrders } from "./route";
import { GET as getOrder } from "./[id]/route";
import { POST as cancelOrder } from "./[id]/cancel/route";
import { GET as getOrderStatus, PATCH as updateStatus } from "./[id]/status/route";
import { POST as confirmPayment } from "./[id]/payment/route";
import { POST as retryEmails } from "./[id]/emails/retry/route";

const ownerId = "11111111-1111-4111-8111-111111111111";
const orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeOrdersSupabaseMock(
  status: string = "confirmed",
  outboxRows: Record<string, unknown>[] = [],
) {
  let currentStatus = status;
  let paymentStatus = "pending";

  return {
    rpc: vi.fn(async (fn: string, params: Record<string, unknown>) => {
      if (fn === "cancel_grocery_order_tx") {
        currentStatus = "cancelled";
        return { data: { orderId, status: "cancelled", outboxId: "outbox-cancel" }, error: null };
      }
      if (fn === "update_grocery_order_status_tx") {
        currentStatus = String(params.p_new_status);
        return { data: { orderId, status: currentStatus, outboxId: "outbox-status" }, error: null };
      }
      if (fn === "confirm_grocery_order_payment_tx") {
        paymentStatus = "confirmed";
        return { data: { orderId, status: currentStatus, paymentStatus: "confirmed", outboxId: "outbox-pay" }, error: null };
      }
      throw new Error(`Unexpected rpc ${fn}`);
    }),
    from: vi.fn((table: string) => {
      const orderRow = {
        id: orderId,
        order_number: "PBO-20261218-ORD1",
        user_id: ownerId,
        idempotency_key: "idem-12345678",
        retailer_id: "shop-b",
        retailer_name: "Zepto (Richmond Town)",
        status: currentStatus,
        payment_method: "upi",
        payment_status: paymentStatus,
        payment_reference: null,
        subtotal_paise: 32200,
        discount_paise: 2500,
        delivery_fee_paise: 3500,
        total_paise: 33200,
        applied_discount_id: "b-upi-25",
        customer_name: "Keshav G",
        customer_email: "keshav@example.com",
        customer_phone: "9876543210",
        delivery_address: { line1: "42 MG Road", city: "Bengaluru", pincode: "560001" },
        notes: null,
        confirmed_by_user_at: "2026-12-18T10:00:00Z",
        cancelled_at: null,
        cancellation_reason: null,
        created_at: "2026-12-18T10:00:00Z",
        updated_at: "2026-12-18T10:00:00Z",
      };

      if (table === "grocery_orders") {
        return {
          select: () => {
            const filters: Record<string, string> = {};
            const chain = {
              eq: vi.fn((k: string, v: string) => {
                filters[k] = v;
                return chain;
              }),
              order: vi.fn(() => ({
                limit: vi.fn(async () => ({ data: [orderRow], error: null })),
              })),
              maybeSingle: vi.fn(async () => ({
                data: filters.user_id === ownerId ? orderRow : null,
                error: null,
              })),
            };
            return chain;
          },
        };
      }
      if (table === "grocery_order_items") {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        };
      }
      if (table === "grocery_order_status_history") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      if (table === "email_outbox") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: outboxRows, error: null }),
            }),
            in: () => ({
              order: async () => ({ data: outboxRows, error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    }),
  };
}

beforeEach(() => {
  authenticatedClient.mockReset();
  deliverOutboxById.mockReset();
  processOutboxRecord.mockReset();
});

describe("orders API routes", () => {
  it("blocks unauthenticated access to orders and single order detail", async () => {
    authenticatedClient.mockResolvedValue({ status: "unauthorized" });
    expect((await listOrders()).status).toBe(401);
    expect(
      (await getOrder(new Request("http://localhost/api/orders/" + orderId) as unknown as NextRequest, {
        params: Promise.resolve({ id: orderId }),
      })).status,
    ).toBe(401);
  });

  it("returns 404 when a different user requests an order they do not own", async () => {
    authenticatedClient.mockResolvedValue({
      status: "ok",
      user: { id: "99999999-9999-4999-8999-999999999999" },
      supabase: makeOrdersSupabaseMock(),
    });
    const res = await getOrder(
      new Request("http://localhost/api/orders/" + orderId) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(res.status).toBe(404);
  });

  it("allows owner read on /status, blocks customer PATCH (403), allows admin PATCH, and handles cancel", async () => {
    const supabase = makeOrdersSupabaseMock("pending_confirmation");
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: ownerId }, supabase });
    deliverOutboxById.mockResolvedValue({ id: "outbox-x", status: "sent", providerMessageId: "re_123" });

    // Owner GET /status succeeds
    const readStatusRes = await getOrderStatus(
      new Request(`http://localhost/api/orders/${orderId}/status`) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(readStatusRes.status).toBe(200);
    expect((await readStatusRes.json()).status).toBe("pending_confirmation");

    // Non-owner GET /status blocked with 404
    authenticatedClient.mockResolvedValue({
      status: "ok",
      user: { id: "99999999-9999-4999-8999-999999999999" },
      supabase,
    });
    expect(
      (
        await getOrderStatus(
          new Request(`http://localhost/api/orders/${orderId}/status`) as unknown as NextRequest,
          { params: Promise.resolve({ id: orderId }) },
        )
      ).status,
    ).toBe(404);

    // Owner customer PATCH /status is forbidden (403)
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: ownerId }, supabase });
    const customerPatchRes = await updateStatus(
      new Request(`http://localhost/api/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "delivered" }),
      }) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(customerPatchRes.status).toBe(403);

    const payRes = await confirmPayment(
      new Request(`http://localhost/api/orders/${orderId}/payment`, {
        method: "POST",
        body: JSON.stringify({ paymentReference: "UTR428901234567" }),
      }) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(payRes.status).toBe(200);
    expect((await payRes.json()).order.paymentStatus).toBe("confirmed");
    expect(deliverOutboxById).toHaveBeenCalledWith(supabase, ownerId, "outbox-pay");

    // Authorized admin PATCH /status succeeds (200)
    authenticatedClient.mockResolvedValue({
      status: "ok",
      user: { id: ownerId, app_metadata: { role: "admin" } },
      supabase,
    });
    const statusRes = await updateStatus(
      new Request(`http://localhost/api/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "preparing", note: "Darkstore packing items" }),
      }) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(statusRes.status).toBe(200);
    expect((await statusRes.json()).order.status).toBe("preparing");
    expect(deliverOutboxById).toHaveBeenCalledWith(supabase, ownerId, "outbox-status");

    // Orders in 'preparing' cannot be cancelled
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: ownerId }, supabase });
    const lateCancel = await cancelOrder(
      new Request(`http://localhost/api/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Too late" }),
      }) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(lateCancel.status).toBe(409);

    // Eligible order in 'confirmed' can be cancelled
    const supabaseEligible = makeOrdersSupabaseMock("confirmed");
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: ownerId }, supabase: supabaseEligible });
    const cancelRes = await cancelOrder(
      new Request(`http://localhost/api/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Changed mind" }),
      }) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).order.status).toBe("cancelled");
    expect(deliverOutboxById).toHaveBeenCalledWith(supabaseEligible, ownerId, "outbox-cancel");
  });

  it("retries failed or retrying outbox emails without re-sending already sent emails", async () => {
    const outboxRows = [
      {
        id: "outbox-sent",
        order_id: orderId,
        user_id: ownerId,
        recipient_email: "keshav@example.com",
        template_type: "order_confirmation",
        dedupe_key: `order:${orderId}:order_confirmation`,
        subject: "Order confirmed",
        payload: {},
        status: "sent",
        attempts: 1,
        max_attempts: 3,
        provider_message_id: "re_already",
        last_error: null,
        next_retry_at: null,
        sent_at: "2026-12-18T10:01:00Z",
        created_at: "2026-12-18T10:00:00Z",
        updated_at: "2026-12-18T10:01:00Z",
      },
      {
        id: "outbox-retry",
        order_id: orderId,
        user_id: ownerId,
        recipient_email: "keshav@example.com",
        template_type: "payment_confirmation",
        dedupe_key: `order:${orderId}:payment_confirmation`,
        subject: "Payment confirmed",
        payload: {},
        status: "retrying",
        attempts: 1,
        max_attempts: 3,
        provider_message_id: null,
        last_error: "HTTP 503",
        next_retry_at: "2026-12-18T10:02:00Z",
        sent_at: null,
        created_at: "2026-12-18T10:01:30Z",
        updated_at: "2026-12-18T10:01:30Z",
      },
    ];
    const supabase = makeOrdersSupabaseMock("confirmed", outboxRows);
    authenticatedClient.mockResolvedValue({ status: "ok", user: { id: ownerId }, supabase });
    processOutboxRecord.mockResolvedValue({
      id: "outbox-retry",
      orderId,
      userId: ownerId,
      recipientEmail: "keshav@example.com",
      templateType: "payment_confirmation",
      dedupeKey: `order:${orderId}:payment_confirmation`,
      subject: "Payment confirmed",
      payload: {},
      status: "sent",
      attempts: 2,
      maxAttempts: 3,
      providerMessageId: "re_retried_123",
      lastError: null,
      nextRetryAt: null,
      sentAt: "2026-12-18T10:02:10Z",
      createdAt: "2026-12-18T10:01:30Z",
      updatedAt: "2026-12-18T10:02:10Z",
    });

    const res = await retryEmails(
      new Request("http://localhost/api/orders/" + orderId + "/emails/retry", {
        method: "POST",
      }) as unknown as NextRequest,
      { params: Promise.resolve({ id: orderId }) },
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.emailDeliveries).toHaveLength(2);
    expect(json.emailDeliveries[0].status).toBe("sent");
    expect(json.emailDeliveries[1].providerMessageId).toBe("re_retried_123");
    expect(processOutboxRecord).toHaveBeenCalledTimes(1);
    expect(processOutboxRecord).toHaveBeenCalledWith(
      supabase,
      ownerId,
      expect.objectContaining({ id: "outbox-retry", status: "retrying" }),
      { forceRetry: true },
    );
  });
});
