import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { verifySameOrigin } from "../../../../../lib/security/http-guards";
import { distributedRateLimit } from "../../../../../lib/security/redis";

const MAX_RAZORPAY_PAISE = 5_000_000;

export async function POST(request?: Request): Promise<Response> {
  if (request && !verifySameOrigin(request)) {
    return Response.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin payment gateway request rejected." } },
      { status: 403 },
    );
  }

  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return Response.json(
      {
        error: {
          code: auth.status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED",
          message: auth.status === "unauthorized" ? "Sign in to initialize payment." : "Supabase is not configured.",
        },
      },
      { status: auth.status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rl = await distributedRateLimit(`pay-rzp:${auth.user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: { code: "RATE_LIMITED", message: "Too many gateway order requests." } },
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

    const { amountPaise } = (body || {}) as { amountPaise?: unknown };
    if (
      typeof amountPaise !== "number" ||
      !Number.isInteger(amountPaise) ||
      amountPaise < 100 ||
      amountPaise > MAX_RAZORPAY_PAISE
    ) {
      return Response.json(
        {
          error: {
            code: "INVALID_AMOUNT",
            message: "amountPaise must be an integer between 100 and 5000000.",
          },
        },
        { status: 400 },
      );
    }

    const orderId = `order_rzp_${Date.now()}`;

    return Response.json(
      {
        success: true,
        orderId,
        amount: amountPaise,
        currency: "INR",
      },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return Response.json(
      { error: { code: "RAZORPAY_ERROR", message: "Could not create Razorpay order." } },
      { status: 500 },
    );
  }
}
