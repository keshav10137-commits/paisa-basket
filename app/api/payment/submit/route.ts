import { authenticatedClient } from "../../../../lib/supabase/auth";
import { verifySameOrigin } from "../../../../lib/security/http-guards";
import { distributedRateLimit } from "../../../../lib/security/redis";
import {
  submitPaymentDetails,
  sanitizeReceiptForPublic,
  PaymentSecurityError,
} from "../../../../lib/payment/service";
import type { SubmitPaymentRequest } from "../../../../lib/payment/types";

export async function POST(request?: Request): Promise<Response> {
  if (request && !verifySameOrigin(request)) {
    return Response.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin payment submission rejected." } },
      { status: 403 },
    );
  }

  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return Response.json(
      {
        error: {
          code: auth.status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED",
          message: auth.status === "unauthorized" ? "Sign in to submit payment details." : "Supabase is not configured.",
        },
      },
      { status: auth.status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rl = await distributedRateLimit(`pay-submit:${auth.user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: { code: "RATE_LIMITED", message: "Too many payment submission attempts." } },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  try {
    let body: unknown = {};
    if (request) {
      try {
        body = await request.json();
      } catch {
        return Response.json(
          { error: { code: "INVALID_REQUEST", message: "Malformed JSON body." } },
          { status: 400 },
        );
      }
    }

    const {
      orderId,
      paymentMethod,
      payerIdentifier,
      transactionRef,
      customerName,
      customerPhone,
      shopId,
      shopName,
      amountPaise,
      items,
    } = (body || {}) as SubmitPaymentRequest;

    if (!transactionRef || typeof transactionRef !== "string" || transactionRef.trim().length < 4) {
      return Response.json(
        { error: { code: "INVALID_TRANSACTION_REF", message: "A valid transaction reference, UTR, or Paytm reference is required." } },
        { status: 400 },
      );
    }

    const updated = await submitPaymentDetails(
      {
        orderId: typeof orderId === "string" && orderId.trim() ? orderId.trim().slice(0, 64) : `PB-${Date.now()}`,
        paymentMethod: paymentMethod || "paytm",
        payerIdentifier,
        transactionRef: transactionRef.trim().slice(0, 120),
        customerName,
        customerPhone,
        shopId,
        shopName,
        amountPaise,
        items,
      },
      auth.user.id,
    );

    const receipt = sanitizeReceiptForPublic(updated);

    return Response.json(
      { success: true, receipt },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    if (err instanceof PaymentSecurityError) {
      return Response.json(
        { error: { code: err.code, message: err.message } },
        { status: err.status },
      );
    }
    return Response.json(
      { error: { code: "PAYMENT_SUBMISSION_FAILED", message: "Failed to submit payment details." } },
      { status: 500 },
    );
  }
}
