import { redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { getValidatedCart } from "@/lib/cart/service";
import type { PaymentMethod } from "@/lib/types";
import CheckoutView from "./view";

export const dynamic = "force-dynamic";

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ payment?: string; eligible?: string }>;
}) {
  const auth = await authenticatedClient();
  if (auth.status === "unauthorized") redirect("/login?next=/checkout");
  if (auth.status === "unconfigured") {
    return (
      <main id="main-content" className="page-shell auth-page">
        <h1>Checkout requires Supabase configuration</h1>
        <p className="muted">Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.</p>
      </main>
    );
  }

  const params = await searchParams;
  const method: PaymentMethod =
    params.payment === "card" || params.payment === "cash" ? params.payment : "upi";
  const eligible = params.eligible !== "off";
  const initialCart = await getValidatedCart(auth.supabase, auth.user.id, method, eligible);

  return (
    <CheckoutView
      initialCart={initialCart}
      defaultEmail={auth.user.email ?? ""}
    />
  );
}
