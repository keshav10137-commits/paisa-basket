import Link from "next/link";
import { getTranslations } from "next-intl/server";
import MerchantSessions from "./sessions";
import { redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { demoCatalog } from "@/lib/demo-data";
import MerchantEditor, { type MerchantOffer } from "./editor";

export const dynamic = "force-dynamic";

export default async function MerchantPage() {
  const t = await getTranslations("merchant");
  const auth = await authenticatedClient();
  if (auth.status !== "ok") redirect("/login?next=/merchant");
  const { data: memberships, error: membershipError } = await auth.supabase
    .from("merchant_store_memberships").select("shop_id").eq("user_id", auth.user.id);
  if (membershipError) return <main id="main-content" className="page-shell merchant-page"><h1>{t("pricesTitle")}</h1><p role="alert">{t("loadAssignmentError")}</p></main>;
  const shopIds = (memberships ?? []).map((membership) => membership.shop_id);
  if (!shopIds.length) return <main id="main-content" className="page-shell merchant-page"><p className="eyebrow">{t("eyebrow")}</p><h1>{t("noShopAssigned")}</h1><p>{t("noShopDescription")}</p><Link href="/dashboard">{t("myBaskets")}</Link></main>;
  const [shopResult, offerResult] = await Promise.all([
    auth.supabase.from("pilot_shops").select("id,name").in("id", shopIds),
    auth.supabase.from("pilot_offers").select("id,shop_id,product_id,package_quantity,price_paise,in_stock,price_source,observed_at").in("shop_id", shopIds).order("product_id"),
  ]);
  if (shopResult.error || offerResult.error) return <main id="main-content" className="page-shell merchant-page"><h1>{t("pricesTitle")}</h1><p role="alert">{t("loadProductsError")}</p></main>;
  const rows = offerResult.data ?? [];
  const historyResult = rows.length
    ? await auth.supabase.from("price_observations")
      .select("offer_id,price_paise,in_stock,source,observed_at")
      .in("offer_id", rows.map((offer) => offer.id))
      .order("observed_at", { ascending: false }).limit(60)
    : { data: [], error: null };
  const shops = (shopResult.data ?? []).map((shop) => ({
    id: shop.id,
    name: shop.name,
    offers: rows.filter((offer) => offer.shop_id === shop.id).map((offer): MerchantOffer => ({
      id: offer.id,
      productName: demoCatalog.products.find((product) => product.id === offer.product_id)?.name ?? offer.product_id,
      unit: demoCatalog.products.find((product) => product.id === offer.product_id)?.unit ?? "g",
      packageQuantity: offer.package_quantity,
      pricePaise: offer.price_paise,
      inStock: offer.in_stock,
      priceSource: offer.price_source,
      observedAt: offer.observed_at,
      history: (historyResult.data ?? []).filter((row) => row.offer_id === offer.id).map((row) => ({
        pricePaise: row.price_paise,
        inStock: row.in_stock,
        source: row.source,
        observedAt: row.observed_at,
      })),
    })),
  }));
  return <main id="main-content" className="page-shell merchant-page">
    {/* Section heading & actions */}
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px", marginBottom: "16px" }}>
      <div>
        <p className="eyebrow">Price &amp; Inventory Management</p>
        <h2>Update your shop prices</h2>
        <p className="muted" style={{ margin: 0 }}>
          Enter the price customers can pay for each pack. Stock changes affect recommendations immediately after saving.
        </p>
      </div>
      <Link href="/merchant/payments" className="primary-button" style={{ minHeight: "44px", padding: "10px 18px", fontSize: "14px" }}>
        💳 Customer Payments &amp; Settlement →
      </Link>
    </div>

    {historyResult.error && <p role="alert">Price history is temporarily unavailable.</p>}
    {shops.map(shop => <MerchantSessions key={shop.id} shopId={shop.id} />)}
    <MerchantEditor shops={shops} />
  </main>;
}
