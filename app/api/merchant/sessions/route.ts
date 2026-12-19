import { authenticatedClient } from "@/lib/supabase/auth";
import { liveJson } from "@/lib/live/server";
export async function POST(req: Request) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return liveJson({ error: "Sign in as an assigned merchant." }, 401);
  try {
    const input = await req.json();
    if (typeof input.shopId !== "string" || typeof input.title !== "string" || !input.title.trim() || input.title.length > 100 || !Array.isArray(input.featuredOfferIds) || input.featuredOfferIds.length > 100 || input.featuredOfferIds.some((id: unknown) => typeof id !== "string") || (input.id !== undefined && (typeof input.id !== "string" || typeof input.active !== "boolean"))) return liveJson({ error: "Invalid session details." }, 400);
    const { data: membership, error } = await auth.supabase.from("merchant_store_memberships").select("shop_id").eq("user_id", auth.user.id).eq("shop_id", input.shopId).maybeSingle();
    if (error || !membership) return liveJson({ error: "You are not assigned to this shop." }, 403);
    const fields = { title: input.title.trim(), featured_offer_ids: [...new Set(input.featuredOfferIds)] };
    const result = input.id
      ? await auth.supabase.from("shopping_sessions").update({ ...fields, active: input.active }).eq("id", input.id).eq("shop_id", input.shopId).select().single()
      : await auth.supabase.from("shopping_sessions").insert({ ...fields, shop_id: input.shopId }).select().single();
    if (result.error) return liveJson({ error: "Unable to save. Feature only your own products; end the existing session before starting another." }, 409);
    return liveJson({ session: result.data });
  } catch { return liveJson({ error: "Invalid session request." }, 400); }
}
