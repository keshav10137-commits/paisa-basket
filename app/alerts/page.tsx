import Link from "next/link";
import { FraudAlertPanel } from "@/app/components/fraud-alert-panel";
import { assessComparison, PAYMENT_ALERT } from "@/lib/fraud-alerts";
import { compareBasket } from "@/lib/compare";
import { demoRequest } from "@/lib/demo-data";
import { loadComparisonCatalog } from "@/lib/supabase/pilot-catalog";
import { Magnetic } from "@/app/components/motion-primitives";

export const dynamic = "force-dynamic";
async function loadAlerts() {
  let alerts = [PAYMENT_ALERT];
  let sourceError = "";
  try {
    const catalog = await loadComparisonCatalog();
    const result = { ...compareBasket(demoRequest, catalog.catalog), priceSource: catalog.priceSource, pilotPriceSources: catalog.pilotPriceSources, pilotShopUpdatedAt: catalog.pilotShopUpdatedAt };
    alerts = [...assessComparison(result, result.cheapestPayableNow, Date.now()), PAYMENT_ALERT];
  } catch { sourceError = "Price source disconnected. Alerts cannot check a current catalogue."; }
  return { alerts, sourceError };
}

export default async function AlertsPage() {
  const { alerts, sourceError } = await loadAlerts();
  return <main id="main-content" className="page-shell alerts-page"><p className="eyebrow">PaisaBasket safety</p><h1>Fraud and deal alerts</h1><p>Review what the app can verify before acting on a deal. This overview checks the demo rice, oil and milk basket. Your own basket alerts appear on its comparison result.</p>
    {sourceError && <p role="alert">{sourceError}</p>}
    <FraudAlertPanel alerts={alerts} title="Current warning signals" />
    <div className="alerts-actions"><Magnetic><Link className="secondary-button" href="/#basket">Build your basket</Link></Magnetic><Magnetic><Link className="secondary-button" href="/live">Browse merchant sessions</Link></Magnetic></div>
    <p className="small-note">These alerts use deterministic price, source and freshness rules. No AI judges merchants or independently verifies a transaction.</p>
  </main>;
}
