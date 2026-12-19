import { authenticatedClient } from "../../../../lib/supabase/auth";
import { getMerchantPayments } from "../../../../lib/payment/service";

export async function GET(request: Request) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return Response.json({ error: "Sign in as a merchant." }, { status: 401 });
  const { data: memberships, error } = await auth.supabase.from("merchant_store_memberships").select("shop_id").eq("user_id", auth.user.id);
  if (error) return Response.json({ error: "Unable to verify shop access." }, { status: 503 });
  const allowed = (memberships ?? []).map(row => row.shop_id);
  const requested = new URL(request.url).searchParams.get("shopId");
  if (requested && !allowed.includes(requested)) return Response.json({ error: "Shop access denied." }, { status: 403 });
  if (!allowed.length) return Response.json({ error: "Merchant assignment required." }, { status: 403 });
  const groups = await Promise.all((requested ? [requested] : allowed).map(shopId => getMerchantPayments(shopId)));
  const payments = groups.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return Response.json({ success: true, count: payments.length, payments }, { headers: { "Cache-Control": "private, no-store" } });
}
