import { describe, expect, it, vi } from "vitest";
import { computeNextRetryIso, processOutboxRecord, sendViaResendApi } from "./resend";
import { renderOrderEmail } from "./templates";
import type { EmailOutboxRecord, OrderEmailTemplateData } from "../orders/types";

const sampleData: OrderEmailTemplateData = {
  orderNumber: "PBO-20261218-AB12CD",
  retailerName: "Zepto (Richmond Town)",
  customerName: "Keshav G",
  status: "confirmed",
  paymentMethod: "upi",
  paymentStatus: "pending",
  subtotalPaise: 32200,
  discountPaise: 2500,
  deliveryFeePaise: 3500,
  totalPaise: 33200,
  items: [
    { productName: "Rice", packageQuantity: 2000, unit: "g", quantity: 1, unitPricePaise: 11000, lineTotalPaise: 11000 },
    { productName: "Oil", packageQuantity: 1000, unit: "ml", quantity: 1, unitPricePaise: 15000, lineTotalPaise: 15000 },
    { productName: "Milk", packageQuantity: 600, unit: "ml", quantity: 2, unitPricePaise: 3100, lineTotalPaise: 6200 },
  ],
};

function makeOutboxSupabaseMock() {
  const updates: Array<Record<string, unknown>> = [];
  const supabase = {
    from: vi.fn(() => ({
      update: vi.fn((patch: Record<string, unknown>) => {
        updates.push(patch);
        return {
          eq: vi.fn().mockReturnThis(),
          in: vi.fn().mockResolvedValue({ error: null }),
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: {
                id: "outbox-1",
                order_id: "ord-1",
                email_type: "order_confirmation",
                idempotency_key: "order_confirmation:ord-1",
                recipient_email: "customer@example.com",
                subject: "Order Confirmed",
                payload: sampleData,
                attempts: 1,
                max_attempts: 3,
                created_at: "2026-12-18T10:00:00Z",
                updated_at: "2026-12-18T10:00:01Z",
                ...patch,
              },
              error: null,
            })),
          })),
        };
      }),
    })),
  };
  return { supabase: supabase as unknown as Parameters<typeof processOutboxRecord>[0], updates };
}

describe("Resend email templates and outbox delivery", () => {
  it("renders all 4 responsive HTML/text templates with itemized totals and status", () => {
    const types = [
      "order_confirmation",
      "order_status_update",
      "order_cancellation",
      "payment_confirmation",
    ] as const;

    for (const t of types) {
      const rendered = renderOrderEmail(t, {
        ...sampleData,
        statusNote: "Packed at darkstore",
        cancellationReason: "Customer changed mind",
        paymentReference: "UTR428901234567",
      });
      expect(rendered.subject).toContain("PBO-20261218-AB12CD");
      expect(rendered.html).toContain("Zepto (Richmond Town)");
      expect(rendered.html).toContain("Rice");
      expect(rendered.html).toContain("332");
      expect(rendered.text).toContain("Final Total");
    }
  });

  it("delivers via Resend API and marks outbox sent with provider message ID", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: "re_msg_999" }),
    });

    const res = await sendViaResendApi(
      {
        to: "customer@example.com",
        subject: "Test",
        html: "<p>Hi</p>",
        text: "Hi",
        idempotencyKey: "order_confirmation:ord-1",
      },
      { apiKey: "re_test_secret_value", fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(res.ok).toBe(true);
    expect(res.providerMessageId).toBe("re_msg_999");

    const { supabase } = makeOutboxSupabaseMock();
    const outbox: EmailOutboxRecord = {
      id: "outbox-1",
      orderId: "ord-1",
      emailType: "order_confirmation",
      idempotencyKey: "order_confirmation:ord-1",
      recipientEmail: "customer@example.com",
      subject: "Order Confirmed",
      payload: sampleData,
      status: "pending",
      attempts: 0,
      maxAttempts: 3,
      providerMessageId: null,
      lastError: null,
      nextRetryAt: null,
      sentAt: null,
      createdAt: "2026-12-18T10:00:00Z",
      updatedAt: "2026-12-18T10:00:00Z",
    };

    const processed = await processOutboxRecord(supabase, "user-1", outbox, {
      apiKey: "re_test_secret_value",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(processed.status).toBe("sent");
    expect(processed.providerMessageId).toBe("re_msg_999");
  });

  it("handles Resend API failure gracefully, schedules retry, and never leaks secrets", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => JSON.stringify({ message: "Upstream error for key re_secret_12345" }),
    });

    const { supabase } = makeOutboxSupabaseMock();
    const outbox: EmailOutboxRecord = {
      id: "outbox-1",
      orderId: "ord-1",
      emailType: "order_confirmation",
      idempotencyKey: "order_confirmation:ord-1",
      recipientEmail: "customer@example.com",
      subject: "Order Confirmed",
      payload: sampleData,
      status: "pending",
      attempts: 0,
      maxAttempts: 3,
      providerMessageId: null,
      lastError: null,
      nextRetryAt: null,
      sentAt: null,
      createdAt: "2026-12-18T10:00:00Z",
      updatedAt: "2026-12-18T10:00:00Z",
    };

    const processed = await processOutboxRecord(supabase, "user-1", outbox, {
      apiKey: "re_secret_12345",
      fetchFn: fetchFn as unknown as typeof fetch,
      now: 1_700_000_000_000,
    });
    expect(processed.status).toBe("failed");
    expect(processed.providerMessageId).toBeNull();
    expect(processed.lastError).not.toContain("re_secret_12345");
    expect(processed.nextRetryAt).toBe(computeNextRetryIso(1, 1_700_000_000_000));
  });

  it("prevents duplicate emails when status is already sent and honors backoff unless forced", async () => {
    const fetchFn = vi.fn();
    const { supabase } = makeOutboxSupabaseMock();

    const alreadySent: EmailOutboxRecord = {
      id: "outbox-1",
      orderId: "ord-1",
      emailType: "order_confirmation",
      idempotencyKey: "order_confirmation:ord-1",
      recipientEmail: "customer@example.com",
      subject: "Order Confirmed",
      payload: sampleData,
      status: "sent",
      attempts: 1,
      maxAttempts: 3,
      providerMessageId: "re_msg_111",
      lastError: null,
      nextRetryAt: null,
      sentAt: "2026-12-18T10:00:01Z",
      createdAt: "2026-12-18T10:00:00Z",
      updatedAt: "2026-12-18T10:00:01Z",
    };

    const skippedSent = await processOutboxRecord(supabase, "user-1", alreadySent, {
      apiKey: "re_test_key",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(skippedSent.status).toBe("sent");
    expect(fetchFn).not.toHaveBeenCalled();

    const futureRetry: EmailOutboxRecord = {
      ...alreadySent,
      status: "failed",
      providerMessageId: null,
      sentAt: null,
      nextRetryAt: new Date(2_000_000_000_000).toISOString(),
    };
    const skippedBackoff = await processOutboxRecord(supabase, "user-1", futureRetry, {
      apiKey: "re_test_key",
      fetchFn: fetchFn as unknown as typeof fetch,
      now: 1_700_000_000_000,
    });
    expect(skippedBackoff.status).toBe("failed");
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
