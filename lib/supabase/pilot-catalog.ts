import { demoCatalog } from "../demo-data";
import { mergePilotCatalog, type PilotCatalog, type PilotOfferRow, type PilotShopRow } from "../pilot-catalog";
import { hasSupabaseConfig } from "./config";
import { createClient } from "./server";

export async function loadComparisonCatalog(): Promise<PilotCatalog> {
  const fallback: PilotCatalog = {
    catalog: demoCatalog,
    priceSource: "sample-unverified",
    pilotPriceSources: [],
    pilotShopUpdatedAt: null,
  };

  if (!hasSupabaseConfig()) return fallback;

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const supabase = await createClient();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error("Supabase catalog query timed out.")), 3000);
    });
    const [shopResult, offerResult] = await Promise.race([
      Promise.all([
        supabase.from("pilot_shops").select("id,name,delivery_fee_paise"),
        supabase.from("pilot_offers").select("id,shop_id,product_id,package_quantity,price_paise,in_stock,price_source,observed_at"),
      ]),
      timeoutPromise,
    ]);

    if (shopResult.error || offerResult.error) {
      console.warn(
        "Could not load pilot shop prices from Supabase, falling back to demo catalog:",
        shopResult.error?.message ?? offerResult.error?.message
      );
      return fallback;
    }

    const merged = mergePilotCatalog(
      (shopResult.data ?? []) as PilotShopRow[],
      (offerResult.data ?? []) as PilotOfferRow[],
    );
    return merged;
  } catch (err) {
    console.warn("Failed to load pilot catalog from Supabase, falling back to demo catalog:", err);
    return fallback;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
