import { redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { getValidatedCart } from "@/lib/cart/service";
import { demoCatalog } from "@/lib/demo-data";
import CartView from "./view";

export const dynamic = "force-dynamic";

export default async function CartPage() {
  const auth = await authenticatedClient();
  if (auth.status === "unauthorized") redirect("/login?next=/cart");
  if (auth.status === "unconfigured") {
    return (
      <main id="main-content" className="page-shell auth-page">
        <h1>Cart requires Supabase configuration</h1>
        <p className="muted">Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to persist carts.</p>
      </main>
    );
  }

  const initialCart = await getValidatedCart(auth.supabase, auth.user.id);
  const shops = demoCatalog.shops.map((s) => ({
    id: s.id,
    name: s.name,
    deliveryFeePaise: s.deliveryFeePaise,
  }));

  return (
    <CartView
      initialCart={initialCart}
      shops={shops}
      userEmail={auth.user.email ?? ""}
    />
  );
}
