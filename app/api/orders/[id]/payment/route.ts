import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { isUuid, verifySameOrigin } from "../../../../../lib/security/http-guards";
import { orderAuthError, orderErrorResponse } from "../../../../../lib/orders/http";
import { confirmGroceryOrderPayment } from "../../../../../lib/orders/service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin payment confirmation rejected." } },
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
    const body = (await request.json().catch(() => ({}))) as { paymentReference?: unknown };
    const paymentReference = typeof body?.paymentReference === "string" ? body.paymentReference : "";
    const { order, emailDelivery } = await confirmGroceryOrderPayment(
      auth.supabase,
      auth.user.id,
      id,
      paymentReference,
    );
    return NextResponse.json(
      { order, emailDelivery },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return orderErrorResponse(err);
  }
}
