import { notFound, redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { hasDemoSession, readDemoBaskets } from "@/lib/demo-session";
import { normalizeBasketRow, reopenBasketUrl } from "@/lib/saved-baskets";

export const dynamic = "force-dynamic";

export default async function ReopenBasketPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticatedClient();
  const isDemo = auth.status !== "ok" && (await hasDemoSession());
  if (auth.status !== "ok" && !isDemo) redirect("/login?next=/dashboard");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  if (auth.status !== "ok") {
    const demoBaskets = await readDemoBaskets();
    const basket = demoBaskets.find((row) => row.id === id);
    if (!basket) notFound();
    redirect(reopenBasketUrl(basket));
  }
  const { data, error } = await auth.supabase
    .from("baskets")
    .select("id,name,payment_method,upi_offer_eligible,budget_paise,created_at,basket_items(product_id,required_quantity)")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (error || !data) notFound();
  redirect(reopenBasketUrl(normalizeBasketRow(data)));
}
