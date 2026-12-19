import type { NextRequest } from "next/server";
import { compareRetailerProduct } from "../../../../../../lib/retailers/normalize";
import { loadComparisonCatalog } from "../../../../../../lib/supabase/pilot-catalog";
import type { PaymentMethod } from "../../../../../../lib/types";
import { handleZeptoRouteError, noStoreJson, requireZeptoSession } from "../../_helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const { id } = await context.params;
    const decodedId = decodeURIComponent(id).trim();
    if (!decodedId) {
      return noStoreJson({ error: { code: "INVALID_REQUEST", message: "Product ID is required." } }, 400);
    }

    const product = await session.adapter.getProductDetails(session.ctx, decodedId);
    const pilot = await loadComparisonCatalog();
    const paymentParam = request.nextUrl.searchParams.get("payment");
    const paymentMethod: PaymentMethod =
      paymentParam === "card" ? "card" : paymentParam === "cash" ? "cash" : "upi";
    const comparison = compareRetailerProduct(product, { catalog: pilot.catalog, paymentMethod });

    return noStoreJson({ product, comparison });
  } catch (err) {
    return handleZeptoRouteError(err, "product_lookup_error", session?.ok ? session.auth : undefined);
  }
}
