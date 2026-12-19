import { describe, expect, it } from "vitest";
import type * as Sentry from "@sentry/nextjs";
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubSentryLog } from "./sentry";

describe("Sentry PII & secret scrubbing", () => {
  it("strips user PII, auth headers, cookies, passwords, OTPs, and tokens from error events", () => {
    const rawEvent = {
      user: {
        id: "user-uuid-123",
        email: "customer@example.com",
        ip_address: "192.168.1.10",
        username: "keshav",
      },
      request: {
        headers: {
          authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.secret",
          cookie: "sb-access-token=secret",
          "x-paisabasket-signature": "v1=deadbeef",
          "content-type": "application/json",
        },
        cookies: { sb: "secret-cookie" },
        data: {
          password: "my-secret-password",
          otp: "998877",
          deliveryAddress: "42 MG Road",
          paymentReference: "UPI123456",
          retailerId: "shop-b",
        },
      },
      exception: {
        values: [
          {
            type: "Error",
            value: "Failed calling Resend with key re_NaQr5MTQ_secret for user@example.com",
          },
        ],
      },
    } as unknown as Sentry.ErrorEvent;

    const scrubbed = scrubSentryEvent(rawEvent)!;
    expect(scrubbed.user?.id).toBe("user-uuid-123");
    expect(scrubbed.user?.email).toBeUndefined();
    expect(scrubbed.user?.ip_address).toBeUndefined();
    expect(scrubbed.request?.cookies).toEqual({});
    expect(scrubbed.request?.headers?.authorization).toBe("[Filtered]");
    expect(scrubbed.request?.headers?.cookie).toBe("[Filtered]");
    expect(scrubbed.request?.headers?.["x-paisabasket-signature"]).toBe("[Filtered]");
    expect(scrubbed.request?.headers?.["content-type"]).toBe("application/json");
    const reqData = scrubbed.request?.data as Record<string, unknown>;
    expect(reqData.password).toBe("[Filtered]");
    expect(reqData.otp).toBe("[Filtered]");
    expect(reqData.paymentReference).toBe("[Filtered]");
    expect(reqData.retailerId).toBe("shop-b");
    expect(scrubbed.exception?.values?.[0]?.value).toContain("[REDACTED_KEY]");
    expect(scrubbed.exception?.values?.[0]?.value).toContain("[REDACTED_EMAIL]");
    expect(scrubbed.exception?.values?.[0]?.value).not.toContain("re_NaQr5MTQ_secret");
    expect(scrubbed.exception?.values?.[0]?.value).not.toContain("user@example.com");
  });

  it("scrubs breadcrumbs and structured logs", () => {
    const bc = scrubSentryBreadcrumb({
      message: "Called API for keshav@example.com with Bearer abc.def",
      data: { token: "secret-tok", step: "checkout" },
    })!;
    expect(bc.message).not.toContain("keshav@example.com");
    expect(bc.message).toContain("Bearer [REDACTED]");
    expect(bc.data?.token).toBe("[Filtered]");
    expect(bc.data?.step).toBe("checkout");

    const log = scrubSentryLog({
      level: "info",
      message: "Dispatched email to test@example.com",
      attributes: {
        password: "secret",
        orderId: "ord-123",
      },
    } as Sentry.Log)!;
    expect(log.message).toContain("[REDACTED_EMAIL]");
    expect(log.attributes?.password).toBeUndefined();
    expect(log.attributes?.orderId).toBe("ord-123");
  });
});
