import { authenticatedClient } from "../../../../../lib/supabase/auth";

export async function POST(request: Request) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return Response.json({ error: "Sign in as an assigned merchant." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  if (!input || typeof input !== "object" || Array.isArray(input)) return Response.json({ error: "Invalid request." }, { status: 400 });
  const body = input as Record<string, unknown>;
  if (typeof body.orderId !== "string" || body.orderId.length > 100 || !["verify", "reject"].includes(String(body.action))) return Response.json({ error: "Enter an order ID and action." }, { status: 400 });
  const { data: payment, error: paymentError } = await auth.supabase.from("customer_payments").select("order_id,shop_id,status").eq("order_id", body.orderId).maybeSingle();
  if (paymentError) return Response.json({ error: "Unable to check payment record." }, { status: 503 });
  if (!payment) return Response.json({ error: "Payment record not found." }, { status: 404 });
  const { data: member, error: memberError } = await auth.supabase.from("merchant_store_memberships").select("shop_id").eq("user_id", auth.user.id).eq("shop_id", payment.shop_id).maybeSingle();
  if (memberError || !member) return Response.json({ error: "You are not assigned to this shop." }, { status: 403 });
  if (payment.status !== "pending") return Response.json({ error: "Only pending records can be reviewed." }, { status: 409 });
  const { data: updated, error: updateError } = await auth.supabase.from("customer_payments").update({ status: body.action === "verify" ? "verified" : "failed", verified_at: new Date().toISOString(), verified_by: auth.user.id }).eq("order_id", payment.order_id).eq("shop_id", payment.shop_id).eq("status", "pending").select("order_id,shop_id,status,verified_at").maybeSingle();
  if (updateError || !updated) return Response.json({ error: "Record changed or update was denied." }, { status: 409 });
  return Response.json({ success: true, payment: updated, message: "Merchant review recorded. Bank settlement is not independently verified." }, { headers: { "Cache-Control": "private, no-store" } });
}
