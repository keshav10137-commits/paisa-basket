import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../lib/supabase/auth";
import { verifySameOrigin } from "../../../lib/security/http-guards";
import { orderAuthError, orderErrorResponse } from "../../../lib/orders/http";
import { placeGroceryOrder } from "../../../lib/orders/service";
import { bandCartValue, bandDiscountAmount, GROCERY_EVENTS } from "../../../lib/analytics/events";
import { captureServerEvent, requestHasAnalyticsConsent } from "../../../lib/analytics/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin checkout request rejected." } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return orderAuthError(auth.status);

  try {
    const body = await request.json().catch(() => null);
    const { order, emailDelivery } = await placeGroceryOrder(auth.supabase, auth.user.id, body);

    const consentGranted = requestHasAnalyticsConsent(request);
    if (consentGranted) {
      const productCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
      const commonProps = {
        order_id: order.id,
        retailer_id: order.retailerId,
        product_count: productCount,
        cart_value_band: bandCartValue(order.totalPaise),
        discount_amount_band: bandDiscountAmount(order.discountPaise),
        payment_method: order.paymentMethod,
        page_name: "/checkout",
        feature_name: "grocery_checkout",
      };
      await Promise.allSettled([
        captureServerEvent(
          GROCERY_EVENTS.CHECKOUT_COMPLETED,
          { ...commonProps, source: "server" },
          {
            distinctId: auth.user.id,
            insertId: `checkout_completed:${order.id}`,
            consentGranted,
          },
        ),
        captureServerEvent(
          GROCERY_EVENTS.ORDER_CREATED,
          { ...commonProps, order_status: order.status, source: "server" },
          {
            distinctId: auth.user.id,
            insertId: `order_created:${order.id}`,
            consentGranted,
          },
        ),
      ]);
    }

    return NextResponse.json(
      { order, emailDelivery },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return orderErrorResponse(err);
  }
}
