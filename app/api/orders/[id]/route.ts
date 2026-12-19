import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../../lib/supabase/auth";
import { isUuid } from "../../../../lib/security/http-guards";
import { orderAuthError, orderErrorResponse } from "../../../../lib/orders/http";
import { getGroceryOrderDetail } from "../../../../lib/orders/service";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
    const order = await getGroceryOrderDetail(auth.supabase, auth.user.id, id);
    return NextResponse.json({ order }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return orderErrorResponse(err);
  }
}
