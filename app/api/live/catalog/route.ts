import { liveJson, loadShoppingCatalog } from "@/lib/live/server";
import { guardApiAbuse } from "@/lib/security/bot-guard";
import { getClientIp } from "@/lib/security/http-guards";
import { logApiError } from "@/lib/security/security-logger";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await guardApiAbuse(request, { key: "live-catalog", limit: 30, windowMs: 60_000 });
  if (!guard.ok) return guard.response;

  try {
    return liveJson(await loadShoppingCatalog());
  } catch (err) {
    logApiError({
      route: "/api/live/catalog",
      method: "GET",
      status: 503,
      ip: getClientIp(request),
      errorCode: "CATALOG_UNAVAILABLE",
      message: err instanceof Error ? err.message : "Catalog load failed",
    });
    return liveJson({ error: "Catalogue disconnected. Current prices cannot be confirmed." }, 503);
  }
}
