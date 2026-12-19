import { redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { listGroceryOrders } from "@/lib/orders/service";
import OrdersView from "./view";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const auth = await authenticatedClient();
  if (auth.status === "unauthorized") redirect("/login?next=/orders");
  if (auth.status === "unconfigured") {
    return (
      <main id="main-content" className="page-shell auth-page">
        <h1>Orders require Supabase configuration</h1>
        <p className="muted">Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.</p>
      </main>
    );
  }

  const orders = await listGroceryOrders(auth.supabase, auth.user.id);
  return <OrdersView initialOrders={orders} userEmail={auth.user.email ?? ""} />;
}
