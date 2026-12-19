import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../lib/supabase/auth";
import { isUuid, verifySameOrigin } from "../../../lib/security/http-guards";
import {
  parseSafeIdentifier,
  parseStrictPositiveInt,
  sanitizePlainText,
} from "../../../lib/security/input-validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return NextResponse.json(
      { error: { code: auth.status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED" } },
      { status: auth.status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data, error } = await auth.supabase
    .from("product_price_alerts")
    .select("id, product_id, offer_id, retailer_id, product_name, target_price_paise, email_enabled, status, last_triggered_at, expires_at, created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: { code: "ALERTS_READ_FAILED", message: "Unable to load price alerts." } },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json({ alerts: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin request rejected." } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return NextResponse.json(
      { error: { code: auth.status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED" } },
      { status: auth.status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    productId?: unknown;
    offerId?: unknown;
    retailerId?: unknown;
    productName?: unknown;
    targetPricePaise?: unknown;
    emailEnabled?: unknown;
  } | null;

  const productIdResult = parseSafeIdentifier(body?.productId, "productId", 128);
  const targetPriceResult = parseStrictPositiveInt(body?.targetPricePaise, {
    field: "targetPricePaise",
    min: 1,
    max: 10_000_000,
  });

  if (!productIdResult.ok || !targetPriceResult.ok || !auth.user.email) {
    return NextResponse.json(
      { error: { code: "INVALID_ALERT", message: "Provide a valid productId and positive integer targetPricePaise." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const offerIdResult =
    body?.offerId != null ? parseSafeIdentifier(body.offerId, "offerId", 128) : null;
  const retailerIdResult =
    body?.retailerId != null ? parseSafeIdentifier(body.retailerId, "retailerId", 64) : null;
  if ((offerIdResult && !offerIdResult.ok) || (retailerIdResult && !retailerIdResult.ok)) {
    return NextResponse.json(
      { error: { code: "INVALID_ALERT", message: "Invalid offerId or retailerId format." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const productId = productIdResult.value;
  const productName = sanitizePlainText(body?.productName, 160) || productId;
  const targetPricePaise = targetPriceResult.value;

  const { data, error } = await auth.supabase
    .from("product_price_alerts")
    .upsert(
      {
        user_id: auth.user.id,
        product_id: productId,
        offer_id: offerIdResult?.ok ? offerIdResult.value : null,
        retailer_id: retailerIdResult?.ok ? retailerIdResult.value : null,
        product_name: productName,
        target_price_paise: targetPricePaise,
        email_enabled: body?.emailEnabled !== false,
        recipient_email: auth.user.email,
        status: "active",
      },
      { onConflict: "user_id,product_id" },
    )
    .select("id, product_id, product_name, target_price_paise, email_enabled, status")
    .single();

  if (error) {
    return NextResponse.json(
      { error: { code: "ALERT_SAVE_FAILED", message: "Unable to save price alert." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json({ alert: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin request rejected." } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return NextResponse.json(
      { error: { code: auth.status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED" } },
      { status: auth.status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const id = request.nextUrl.searchParams.get("id")?.trim();
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: { code: "INVALID_REQUEST", message: "Provide a valid alert UUID." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { error } = await auth.supabase
    .from("product_price_alerts")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id);

  if (error) {
    return NextResponse.json(
      { error: { code: "ALERT_DELETE_FAILED", message: "Unable to delete price alert." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "private, no-store" } });
}
