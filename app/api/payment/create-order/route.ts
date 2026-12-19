import { authenticatedClient } from "../../../../lib/supabase/auth";
import { verifySameOrigin } from "../../../../lib/security/http-guards";
import { distributedRateLimit } from "../../../../lib/security/redis";
import { createPaymentOrder, PaymentSecurityError } from "../../../../lib/payment/service";
import type { CreateOrderRequest } from "../../../../lib/payment/types";

const MAX_PAYMENT_PAISE = 5_000_000;

export async function POST(request?: Request): Promise<Response> {
  if (request && !verifySameOrigin(request)) {
    return Response.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin payment request rejected." } },
      { status: 403 },
    );
  }

  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return Response.json(
      {
        error: {
          code: auth.status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED",
          message: auth.status === "unauthorized" ? "Sign in to create a payment order." : "Supabase is not configured.",
        },
      },
      { status: auth.status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rl = await distributedRateLimit(`pay-create:${auth.user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: { code: "RATE_LIMITED", message: "Too many payment attempts. Please wait." } },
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

    const { shopId, shopName, amountPaise, items, customerName, customerPhone } = (body || {}) as CreateOrderRequest;

    if (
      !shopId ||
      typeof shopId !== "string" ||
      typeof amountPaise !== "number" ||
      !Number.isInteger(amountPaise) ||
      amountPaise < 100 ||
      amountPaise > MAX_PAYMENT_PAISE
    ) {
      return Response.json(
        {
          error: {
            code: "INVALID_AMOUNT",
            message: "Valid shop ID and integer amount between 100 and 5000000 paise are required.",
          },
        },
        { status: 400 },
      );
    }

    const record = await createPaymentOrder(
      {
        shopId: shopId.trim().slice(0, 80),
        shopName: typeof shopName === "string" && shopName.trim() ? shopName.trim().slice(0, 120) : "PaisaBasket Grocery Store",
        amountPaise,
        items: Array.isArray(items) ? items : [],
        customerName,
        customerPhone,
      },
      auth.user.id,
    );

    return Response.json(
      { success: true, order: record },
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
      { error: { code: "ORDER_CREATION_FAILED", message: "Failed to create order." } },
      { status: 500 },
    );
  }
}
