import { NextResponse } from "next/server";
import { authenticatedClient } from "../../../../lib/supabase/auth";
import { hasDemoSession, readDemoBaskets } from "../../../../lib/demo-session";
import { normalizeBasketRow } from "../../../../lib/saved-baskets";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticatedClient();
  const isDemo = auth.status !== "ok" && (await hasDemoSession());
  if (auth.status === "unconfigured" && !isDemo)
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  if (auth.status !== "ok" && !isDemo)
    return NextResponse.json({ error: "Sign in to access saved baskets." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    return NextResponse.json({ error: "Basket not found." }, { status: 404 });
  if (auth.status !== "ok") {
    const basket = (await readDemoBaskets()).find((row) => row.id === id);
    if (!basket) return NextResponse.json({ error: "Basket not found." }, { status: 404 });
    return NextResponse.json({ basket }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const { data, error } = await auth.supabase
    .from("baskets")
    .select("id,name,payment_method,upi_offer_eligible,budget_paise,created_at,basket_items(product_id,required_quantity)")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Could not load basket." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Basket not found." }, { status: 404 });
  return NextResponse.json({ basket: normalizeBasketRow(data) }, { headers: { "Cache-Control": "private, no-store" } });
}
