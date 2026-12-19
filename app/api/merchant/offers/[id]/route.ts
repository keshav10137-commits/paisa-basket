import { NextResponse } from "next/server";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { parseMerchantUpdate } from "../../../../../lib/merchant-prices";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return NextResponse.json({ error: "Sign in to edit prices." }, { status: 401 });
  let input;
  try {
    input = parseMerchantUpdate(await request.json());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid update." }, { status: 400 });
  }
  const { id } = await params;
  const { data: offer, error: offerError } = await auth.supabase
    .from("pilot_offers").select("id,shop_id").eq("id", id).maybeSingle();
  if (offerError) return NextResponse.json({ error: "Could not load this offer." }, { status: 500 });
  if (!offer) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
  const { data: membership, error: membershipError } = await auth.supabase
    .from("merchant_store_memberships")
    .select("shop_id")
    .eq("user_id", auth.user.id)
    .eq("shop_id", offer.shop_id)
    .maybeSingle();
  if (membershipError) return NextResponse.json({ error: "Could not verify shop access." }, { status: 500 });
  if (!membership) return NextResponse.json({ error: "You are not assigned to this shop." }, { status: 403 });
  const { data: updated, error: updateError } = await auth.supabase
    .from("pilot_offers")
    .update({ price_paise: input.pricePaise, in_stock: input.inStock })
    .eq("id", id)
    .eq("shop_id", offer.shop_id)
    .select("id,price_paise,in_stock,price_source,observed_at")
    .maybeSingle();
  if (updateError || !updated)
    return NextResponse.json({ error: "Could not update this offer." }, { status: 403 });
  return NextResponse.json({ offer: updated }, { headers: { "Cache-Control": "private, no-store" } });
}
