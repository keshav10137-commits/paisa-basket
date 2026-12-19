import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../lib/supabase/auth";
import {
  addCartItem,
  clearUserCart,
  getValidatedCart,
  loadSingleShopPlanIntoCart,
  removeCartItem,
  updateCartItemQuantity,
} from "../../../lib/cart/service";
import { CartError } from "../../../lib/cart/types";
import { getRequestLocale, tApi } from "../../../lib/i18n/server-messages";
import type { PaymentMethod } from "../../../lib/types";

export const dynamic = "force-dynamic";

function parsePaymentMethod(raw: unknown): PaymentMethod {
  return raw === "card" || raw === "cash" ? raw : "upi";
}

async function errorResponse(err: unknown, request?: Request) {
  const locale = await getRequestLocale(request);
  if (err instanceof CartError) {
    const localized =
      err.code === "SINGLE_RETAILER_CONFLICT"
        ? await tApi(locale, "SINGLE_RETAILER_ONLY")
        : err.code === "OUT_OF_STOCK" || err.code === "CART_EMPTY"
          ? await tApi(locale, err.code)
          : err.message;
    return NextResponse.json(
      { error: { code: err.code, message: localized, details: err.details } },
      { status: err.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  console.error("Cart route error:", err);
  return NextResponse.json(
    { error: { code: "CART_ERROR", message: await tApi(locale, "INVALID_INPUT") } },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

function authError(status: "unauthorized" | "unconfigured") {
  return NextResponse.json(
    {
      error: {
        code: status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED",
        message: status === "unauthorized" ? "Sign in to manage your grocery cart." : "Supabase is not configured.",
      },
    },
    { status: status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return authError(auth.status);
  try {
    const method = parsePaymentMethod(request.nextUrl.searchParams.get("payment"));
    const eligible = request.nextUrl.searchParams.get("eligible") !== "off";
    const cart = await getValidatedCart(auth.supabase, auth.user.id, method, eligible);
    return NextResponse.json({ cart }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return authError(auth.status);
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      throw new CartError("INVALID_REQUEST", "Request body must be a JSON object.", 400);
    }

    const paymentMethod = parsePaymentMethod(body.paymentMethod);
    const upiOfferEligible = body.upiOfferEligible !== false;
    const replaceCart = body.replaceCart === true;

    if (typeof body.shopId === "string" && Array.isArray(body.lines)) {
      const lines = body.lines.map((entry) => {
        const line = (entry ?? {}) as Record<string, unknown>;
        return {
          offerId: typeof line.offerId === "string" ? line.offerId.trim() : "",
          quantity: typeof line.quantity === "number" ? line.quantity : 0,
        };
      });
      const cart = await loadSingleShopPlanIntoCart(auth.supabase, auth.user.id, {
        shopId: body.shopId.trim(),
        lines,
        replaceCart,
        paymentMethod,
        upiOfferEligible,
      });
      return NextResponse.json({ cart }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
    }

    if (typeof body.offerId !== "string" || !body.offerId.trim()) {
      throw new CartError("INVALID_REQUEST", "offerId is required.", 400);
    }
    const quantity = body.quantity === undefined ? 1 : Number(body.quantity);
    const cart = await addCartItem(auth.supabase, auth.user.id, {
      offerId: body.offerId.trim(),
      quantity,
      replaceCart,
      paymentMethod,
      upiOfferEligible,
    });
    return NextResponse.json({ cart }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return authError(auth.status);
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.offerId !== "string" || !body.offerId.trim()) {
      throw new CartError("INVALID_REQUEST", "offerId and integer quantity are required.", 400);
    }
    const quantity = Number(body.quantity);
    const cart = await updateCartItemQuantity(auth.supabase, auth.user.id, {
      offerId: body.offerId.trim(),
      quantity,
      paymentMethod: parsePaymentMethod(body.paymentMethod),
      upiOfferEligible: body.upiOfferEligible !== false,
    });
    return NextResponse.json({ cart }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return authError(auth.status);
  try {
    const offerId = request.nextUrl.searchParams.get("offerId")?.trim();
    if (!offerId) {
      await clearUserCart(auth.supabase, auth.user.id);
      const cart = await getValidatedCart(auth.supabase, auth.user.id);
      return NextResponse.json({ cart }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const cart = await removeCartItem(
      auth.supabase,
      auth.user.id,
      offerId,
      parsePaymentMethod(request.nextUrl.searchParams.get("payment")),
      request.nextUrl.searchParams.get("eligible") !== "off",
    );
    return NextResponse.json({ cart }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
