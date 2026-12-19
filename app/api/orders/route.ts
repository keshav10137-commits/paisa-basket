import { NextResponse } from "next/server";
import { authenticatedClient } from "../../../lib/supabase/auth";
import { orderAuthError, orderErrorResponse } from "../../../lib/orders/http";
import { listGroceryOrders } from "../../../lib/orders/service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return orderAuthError(auth.status);

  try {
    const orders = await listGroceryOrders(auth.supabase, auth.user.id);
    return NextResponse.json({ orders }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return orderErrorResponse(err);
  }
}
