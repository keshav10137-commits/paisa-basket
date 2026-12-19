import { createHash } from "node:crypto";
import { createClient } from "../supabase/server";
import { hasSupabaseConfig } from "../supabase/config";
import { demoCatalog } from "../demo-data";
import type { CompareRequest } from "../types";
import { compareShopping, type ShoppingCatalog, type LiveQuote } from "./catalog";

export async function loadShoppingCatalog(): Promise<ShoppingCatalog> {
  if (!hasSupabaseConfig()) throw new Error("Supabase is not configured.");
  const client = await createClient();
  const results = await Promise.all([
    client.from("shopping_sessions").select("id,shop_id,title,active,featured_offer_ids,created_at").order("created_at", { ascending: false }).limit(100),
    client.from("pilot_shops").select("id,name,delivery_fee_paise"),
    client.from("pilot_offers").select("id,shop_id,product_id,package_quantity,price_paise,in_stock,price_source,observed_at"),
  ]);
  if (results.some(r => r.error)) throw new Error("Catalogue disconnected. Unable to check current prices.");
  const offers = results[2].data ?? [];
  // Existing product metadata only; all prices, stock, packs and shops come from the database.
  const products = demoCatalog.products.filter(p => offers.some(o => o.product_id === p.id));
  return { sessions: results[0].data ?? [], shops: results[1].data ?? [], offers, products, fetchedAt: new Date().toISOString(), video: { status: "unconfigured" } } as ShoppingCatalog;
}
export async function freshQuote(request: CompareRequest, sessionId: string): Promise<LiveQuote> {
  const data = await loadShoppingCatalog();
  const comparison = compareShopping(request, data, sessionId);
  // Includes all purchasable alternatives, fees, eligibility method and quantities;
  // refresh timestamps alone do not require reviewing an unchanged total.
  const fingerprint = createHash("sha256").update(JSON.stringify({ sessionId, request,
    offers: comparison.offers.slice().sort((a,b) => a.id.localeCompare(b.id)),
    plans: comparison.oneShopPlans, winner: comparison.cheapestPayableNow,
  })).digest("hex");
  return { comparison, fingerprint, sessionId, checkedAt: data.fetchedAt };
}
export function liveJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
