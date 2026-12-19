import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { isUuid, verifySameOrigin } from "../../../../../lib/security/http-guards";
import { orderAuthError, orderErrorResponse } from "../../../../../lib/orders/http";
import { cancelGroceryOrder } from "../../../../../lib/orders/service";
import { bandCartValue, GROCERY_EVENTS } from "../../../../../lib/analytics/events";
import { captureServerEvent, requestHasAnalyticsConsent } from "../../../../../lib/analytics/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin cancellation request rejected." } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return orderAuthError(auth.status);

  try {
    const { id } = await params;
    if (!isUuid(id)) {
      return NextResponse.json(
        { error: { code: "INVALID_ORDER_ID", message: "Invalid order ID format." } },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const body = (await request.json().catch(() => ({}))) as { reason?: unknown };
    const reason = typeof body?.reason === "string" ? body.reason : undefined;
    const { order, emailDelivery } = await cancelGroceryOrder(auth.supabase, auth.user.id, id, reason);

    const consentGranted = requestHasAnalyticsConsent(request);
    if (consentGranted) {
      await captureServerEvent(
        GROCERY_EVENTS.ORDER_CANCELLED,
        {
          order_id: order.id,
          retailer_id: order.retailerId,
          cart_value_band: bandCartValue(order.totalPaise),
          page_name: `/orders/${order.id}`,
          feature_name: "order_management",
          source: "server",
        },
        {
          distinctId: auth.user.id,
          insertId: `order_cancelled:${order.id}`,
          consentGranted,
        },
      );
    }

    return NextResponse.json(
      { order, emailDelivery },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return orderErrorResponse(err);
  }
}
