import { notFound, redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { getGroceryOrderDetail } from "@/lib/orders/service";
import { OrderError } from "@/lib/orders/types";
import OrderDetailView from "./view";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await authenticatedClient();
  if (auth.status === "unauthorized") redirect("/login?next=/orders");
  if (auth.status === "unconfigured") {
    return (
      <main id="main-content" className="page-shell auth-page">
        <h1>Orders require Supabase configuration</h1>
      </main>
    );
  }

  const { id } = await params;
  let order;
  try {
    order = await getGroceryOrderDetail(auth.supabase, auth.user.id, id);
  } catch (err) {
    if (err instanceof OrderError && err.status === 404) notFound();
    throw err;
  }

  return <OrderDetailView initialOrder={order} />;
}
