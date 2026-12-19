import { NextResponse } from "next/server";
import { authenticatedClient } from "../../../lib/supabase/auth";
import { appendDemoBasket, hasDemoSession, readDemoBaskets } from "../../../lib/demo-session";
import { normalizeBasketRow, parseSaveBasket } from "../../../lib/saved-baskets";

export const dynamic = "force-dynamic";

function accessError(status: "unauthorized" | "unconfigured") {
  return NextResponse.json(
    { error: status === "unauthorized" ? "Sign in to access saved baskets." : "Supabase is not configured." },
    { status: status === "unauthorized" ? 401 : 503 },
  );
}

export async function GET() {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    if (await hasDemoSession()) {
      return NextResponse.json({ baskets: await readDemoBaskets() }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return accessError(auth.status);
  }
  const { data, error } = await auth.supabase
    .from("baskets")
    .select("id,name,payment_method,upi_offer_eligible,budget_paise,created_at,basket_items(product_id,required_quantity)")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "Could not load baskets." }, { status: 500 });
  return NextResponse.json({ baskets: data.map(normalizeBasketRow) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const auth = await authenticatedClient();
  const isDemo = auth.status !== "ok" && (await hasDemoSession());
  if (auth.status !== "ok" && !isDemo) return accessError(auth.status);
  let input;
  try {
    input = parseSaveBasket(await request.json());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid basket." }, { status: 400 });
  }
  if (auth.status !== "ok") {
    const created = await appendDemoBasket(input);
    return NextResponse.json({ id: created.id }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  }
  const { data: basket, error: basketError } = await auth.supabase
    .from("baskets")
    .insert({
      user_id: auth.user.id,
      name: input.name,
      payment_method: input.paymentMethod,
      upi_offer_eligible: input.upiOfferEligible,
      budget_paise: input.budgetPaise,
    })
    .select("id")
    .single();
  if (basketError || !basket)
    return NextResponse.json({ error: "Could not save basket." }, { status: 500 });
  const { error: itemsError } = await auth.supabase.from("basket_items").insert(
    input.items.map((item) => ({
      basket_id: basket.id,
      product_id: item.productId,
      required_quantity: item.requiredQuantity,
    })),
  );
  if (itemsError) {
    await auth.supabase.from("baskets").delete().eq("id", basket.id).eq("user_id", auth.user.id);
    return NextResponse.json({ error: "Could not save basket items." }, { status: 500 });
  }
  return NextResponse.json({ id: basket.id }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
