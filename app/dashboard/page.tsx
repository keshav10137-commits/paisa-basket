import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticatedClient } from "@/lib/supabase/auth";
import { normalizeBasketRow, reopenBasketUrl } from "@/lib/saved-baskets";
import { signOut } from "@/app/login/actions";
import { demoCatalog } from "@/lib/demo-data";
import { DEMO_ACCOUNT_EMAIL, hasDemoSession, readDemoBaskets } from "@/lib/demo-session";
import { Magnetic, Spotlight, Tilt } from "@/app/components/motion-primitives";

export const dynamic = "force-dynamic";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ signOutError?: string }> }) {
  const params = await searchParams;
  const auth = await authenticatedClient();
  const isDemo = auth.status !== "ok" && (await hasDemoSession());
  if (auth.status === "unauthorized" && !isDemo) redirect("/login?next=/dashboard");
  if (auth.status === "unconfigured" && !isDemo) return <main id="main-content" className="page-shell auth-page"><h1>Saved baskets need Supabase.</h1><p>Add the public project URL and publishable key to enable your dashboard.</p><Link href="/">Back to demo</Link></main>;

  let baskets;
  let error = false;
  let userEmail: string | undefined;

  if (auth.status === "ok") {
    const res = await auth.supabase
      .from("baskets")
      .select("id,name,payment_method,upi_offer_eligible,budget_paise,created_at,basket_items(product_id,required_quantity)")
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false });
    baskets = res.data?.map(normalizeBasketRow) ?? [];
    error = Boolean(res.error);
    userEmail = auth.user.email;
  } else {
    baskets = await readDemoBaskets();
    userEmail = `${DEMO_ACCOUNT_EMAIL} (Demo session)`;
  }

  return <main id="main-content" className="page-shell dashboard-page">
    <div className="section-heading"><div><p className="eyebrow">Your account</p><h1>Saved baskets</h1><p className="muted">Signed in as {userEmail}</p></div><div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>{auth.status === "ok" && <Link className="secondary-button" href="/login/reset-password">Change password</Link>}<form action={signOut}><button className="secondary-button" type="submit">Sign out</button></form></div></div>
    <Magnetic>
      <Link className="primary-button dashboard-new" href="/#basket">Build another basket <span aria-hidden="true">→</span></Link>
    </Magnetic>
    {params.signOutError === "1" && <p role="alert" className="form-error">Sign-out did not complete. Please try again.</p>}
    {error && <p className="form-error" role="alert">Could not load your baskets. Try refreshing this page.</p>}
    {!error && baskets.length === 0 && <div className="panel empty-state"><h2>No saved baskets yet</h2><p>Compare a basket and choose Save basket on the results page.</p></div>}
    <div className="saved-grid">{baskets.map(basket => <Tilt key={basket.id} rotationFactor={4}><article className="panel mp-spotlight-parent"><Spotlight size={220} color="rgba(16, 185, 129, 0.13)" /><p className="eyebrow">Saved {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(basket.createdAt))}</p><h2>{basket.name}</h2><p className="muted">{basket.items.map(item => { const product = demoCatalog.products.find(p => p.id === item.productId); return `${product?.name ?? item.productId} ${item.requiredQuantity / 1000} ${product?.unit === "g" ? "kg" : "L"}`; }).join(" · ")}</p><p className="small-note">{basket.paymentMethod.toUpperCase()} · {basket.upiOfferEligible ? "UPI demo offer eligible" : "UPI demo offer off"}</p><Magnetic style={{ width: "100%" }}><Link className="primary-button" style={{ width: "100%" }} href={`/dashboard/baskets/${basket.id}`}>Reopen and compare <span aria-hidden="true">→</span></Link></Magnetic><Link className="text-button" href={reopenBasketUrl(basket)}>Open results directly</Link></article></Tilt>)}</div>
  </main>;
}
