import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { getMerchantPayments } from "@/lib/payment/service";
import MerchantPaymentsTable from "./payments-table";

export const dynamic = "force-dynamic";

export default async function MerchantPaymentsPage({
  searchParams,
}: {
  searchParams?: Promise<{ key?: string; demo?: string; shopId?: string }>;
}) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") redirect("/login?next=/merchant/payments");
  const { data: memberships, error: membershipError } = await auth.supabase
    .from("merchant_store_memberships").select("shop_id").eq("user_id", auth.user.id);
  if (membershipError) return <main id="main-content" className="page-shell merchant-page"><h1>Merchant payments</h1><p role="alert">Unable to verify shop assignment.</p></main>;
  const shopIds = (memberships ?? []).map(row => row.shop_id);
  if (!shopIds.length) return <main id="main-content" className="page-shell merchant-page"><h1>Access restricted</h1><p>Your account has no merchant assignment.</p><Link href="/dashboard">My baskets</Link></main>;
  const requested = searchParams ? (await searchParams).shopId : undefined;
  if (requested && !shopIds.includes(requested)) return <main id="main-content" className="page-shell merchant-page"><h1>Access restricted</h1><p role="alert">You are not assigned to this shop.</p></main>;
  const paymentGroups = await Promise.all((requested ? [requested] : shopIds).map(shopId => getMerchantPayments(shopId)));
  const payments = paymentGroups.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <main id="main-content" className="page-shell merchant-page" style={{ paddingBottom: "64px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px", marginBottom: "24px" }}>
        <div>
          <p className="eyebrow">Merchant &amp; Admin Security Console</p>
          <h1 style={{ marginBottom: "8px" }}>Customer Payments &amp; Settlement Desk</h1>
          <p className="muted" style={{ margin: 0 }}>
            Assigned-shop records only. A merchant review of a payment reference does not verify bank settlement.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px" }}>
          <Link href="/merchant" className="secondary-button" style={{ minHeight: "44px", padding: "10px 16px", fontSize: "13px" }}>
            ← Store Catalog
          </Link>
          <Link href="/live" className="secondary-button" style={{ minHeight: "44px", padding: "10px 16px", fontSize: "13px" }}>
            Live Sessions
          </Link>
        </div>
      </div>

      <MerchantPaymentsTable initialPayments={payments} />
    </main>
  );
}
