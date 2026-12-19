import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../../lib/supabase/auth";
import { getValidatedCart } from "../../../../lib/cart/service";
import { CartError } from "../../../../lib/cart/types";
import type { PaymentMethod } from "../../../../lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return NextResponse.json(
      {
        error: {
          code: auth.status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED",
          message: auth.status === "unauthorized" ? "Sign in to validate your grocery cart." : "Supabase is not configured.",
        },
      },
      { status: auth.status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const paymentMethod: PaymentMethod =
      body.paymentMethod === "card" || body.paymentMethod === "cash" ? body.paymentMethod : "upi";
    const upiOfferEligible = body.upiOfferEligible !== false;
    const cart = await getValidatedCart(auth.supabase, auth.user.id, paymentMethod, upiOfferEligible);
    return NextResponse.json({ cart }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof CartError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, details: err.details } },
        { status: err.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { error: { code: "CART_VALIDATION_FAILED", message: "Unable to validate cart." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
