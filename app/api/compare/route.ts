import { CompareError, compareBasket, parseCompareRequest } from "../../../lib/compare";
import { loadComparisonCatalog } from "../../../lib/supabase/pilot-catalog";
import { getClientIp } from "../../../lib/security/http-guards";
import { distributedRateLimit } from "../../../lib/security/redis";

export async function POST(request: Request): Promise<Response> {
  const rl = await distributedRateLimit(`compare:${getClientIp(request)}`, 60, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: { code: "RATE_LIMITED", message: "Too many comparison requests. Please wait." } },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new CompareError("INVALID_REQUEST", "Malformed JSON body.");
    }
    const parsed = parseCompareRequest(body);
    const pilot = await loadComparisonCatalog();
    const result = compareBasket(parsed, pilot.catalog);
    const neededProductIds = new Set(parsed.items.map((item) => item.productId));
    const neededOfferIds = new Set<string>();
    const collectPlanIds = (plan: typeof result.cheapestPayableNow | null) => {
      if (!plan) return;
      for (const line of plan.lines) {
        neededProductIds.add(line.productId);
        neededOfferIds.add(line.offerId);
      }
    };
    collectPlanIds(result.cheapestPayableNow);
    collectPlanIds(result.cheapestOneShop);
    for (const plan of result.oneShopPlans) collectPlanIds(plan);

    return Response.json({
      ...result,
      products: result.products.filter((p) => neededProductIds.has(p.id)),
      offers: result.offers.filter((o) => neededOfferIds.has(o.id)),
      priceSource: pilot.priceSource,
      pilotPriceSources: pilot.pilotPriceSources.filter((s) => neededOfferIds.has(s.offerId)),
      pilotShopUpdatedAt: pilot.pilotShopUpdatedAt,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CompareError) {
      const status = error.code === "INVALID_REQUEST" ? 400 : 422;
      return Response.json({ error: { code: error.code, message: error.message } }, { status });
    }
    console.error("Comparison failed", error);
    return Response.json({ error: { code: "COMPARISON_FAILED", message: "Unable to compare this basket." } }, { status: 500 });
  }
}
