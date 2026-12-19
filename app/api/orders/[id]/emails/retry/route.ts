import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../../../../lib/supabase/auth";
import { isUuid, verifySameOrigin } from "../../../../../../lib/security/http-guards";
import { orderAuthError, orderErrorResponse } from "../../../../../../lib/orders/http";
import { retryOrderEmails } from "../../../../../../lib/orders/service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin retry request rejected." } },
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
    const emailDeliveries = await retryOrderEmails(auth.supabase, auth.user.id, id);
    return NextResponse.json(
      { emailDeliveries },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return orderErrorResponse(err);
  }
}
