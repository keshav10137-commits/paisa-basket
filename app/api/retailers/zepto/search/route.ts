import type { NextRequest } from "next/server";
import { compareRetailerProduct } from "../../../../../lib/retailers/normalize";
import { loadComparisonCatalog } from "../../../../../lib/supabase/pilot-catalog";
import { recordZeptoSearch } from "../../../../../lib/retailers/zepto/store";
import type { PaymentMethod } from "../../../../../lib/types";
import { distributedRateLimit } from "../../../../../lib/security/redis";
import { handleZeptoRouteError, noStoreJson, requireZeptoSession } from "../_helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const rl = await distributedRateLimit(`zepto-search:${session.auth.user.id}`, 30, 60_000);
    if (!rl.allowed) {
      return noStoreJson(
        { error: { code: "RATE_LIMITED", message: "Too many Zepto searches. Please wait." } },
        429,
      );
    }

    const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
    const category = request.nextUrl.searchParams.get("category")?.trim() || undefined;
    const location = request.nextUrl.searchParams.get("location")?.trim() || undefined;
    const pageRaw = Number(request.nextUrl.searchParams.get("page") || "1");
    const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const includeComparison = request.nextUrl.searchParams.get("compare") !== "false";
    const paymentParam = request.nextUrl.searchParams.get("payment");
    const paymentMethod: PaymentMethod =
      paymentParam === "card" ? "card" : paymentParam === "cash" ? "cash" : "upi";

    if (!query && !category) {
      return noStoreJson(
        { error: { code: "INVALID_REQUEST", message: "Enter a product query or category to search Zepto." } },
        400,
      );
    }

    const result = await session.adapter.searchProducts(session.ctx, {
      query: query || category || "",
      category,
      location,
      page,
    });

    await recordZeptoSearch(session.auth.supabase, {
      userId: session.auth.user.id,
      query: query || category || "",
      category,
      locationLabel: location,
      products: result.products,
    });

    let comparisons = undefined;
    if (includeComparison && result.products.length > 0) {
      const pilot = await loadComparisonCatalog();
      comparisons = result.products.slice(0, 12).map((product) =>
        compareRetailerProduct(product, { catalog: pilot.catalog, paymentMethod }),
      );
    }

    return noStoreJson({
      ...result,
      comparisons,
    });
  } catch (err) {
    return handleZeptoRouteError(err, "search_error", session?.ok ? session.auth : undefined);
  }
}
