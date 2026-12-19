"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useCatalog } from "../live/use-catalog";
import { advanceSavings, emptySavings, expiryStage, parseRupees, restoreSavings, savingsSummary, type SavingsState } from "@/lib/savings";
import type { CompareResponse } from "@/lib/types";
import { formatMoney as money, formatQuantity } from "@/lib/receipt-utils";
import {
  AnimatedMoney,
  AnimatedNumber,
  GlowEffect,
  Magnetic,
  Spotlight,
  Tilt,
} from "../components/motion-primitives";
const STORAGE_KEY = "paisabasket:savings:v1";

export default function SavingsView() {
  const { data, connected, error, now } = useCatalog();
  const [state, setState] = useState<SavingsState>(emptySavings);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const [notificationStatus, setNotificationStatus] = useState("Browser notifications off");
  const notify = useRef(false);
  const stateRef = useRef(state);
  const [result, setResult] = useState<CompareResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState("");
  function commit(next: SavingsState) {
    stateRef.current = next; setState(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); }
    catch { setMessage("Device storage is unavailable. Changes last only until this page closes."); }
  }
  useEffect(() => {
    // Browser-only storage is loaded after hydration; no personalized server HTML.
    const timer = setTimeout(() => {
      try { const saved = restoreSavings(localStorage.getItem(STORAGE_KEY)); stateRef.current = saved; setState(saved); }
      catch { setMessage("Device storage unavailable; this session still works."); }
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!ready || !now) return;
    const timer = setTimeout(() => {
      const previous = stateRef.current;
      const next = advanceSavings(previous, data?.offers ?? [], now, connected);
      if (next === previous) return;
      if (notify.current && typeof Notification !== "undefined" && Notification.permission === "granted") {
        const oldIds = new Set(previous.alerts.map(a => a.id));
        const additions = next.alerts.filter(a => !oldIds.has(a.id));
        if (additions.length) {
          try { new Notification("PaisaBasket savings alert", { body: additions.length > 1 ? `${additions.length} new reminders or price alerts. Open Savings to review.` : additions[0].message, tag: "paisabasket-savings" }); }
          catch { setNotificationStatus("Browser notifications unavailable here; alerts appear below."); }
        }
      }
      stateRef.current = next; setState(next);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { setMessage("Unable to save alerts on this device."); }
    }, 0);
    return () => clearTimeout(timer);
  }, [data, connected, now, ready]);
  async function enableNotifications() {
    if (!("Notification" in window) || !window.isSecureContext) { setNotificationStatus("This browser requires notification support and HTTPS (or localhost). In-app alerts remain available."); return; }
    try {
      const permission = await Notification.requestPermission();
      notify.current = permission === "granted";
      setNotificationStatus(permission === "granted" ? "Browser notifications enabled for this visit" : "Notifications not allowed. You can change this in browser site settings.");
    } catch { setNotificationStatus("Browser notifications unavailable. In-app alerts remain available."); }
  }
  function watch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    try {
      const offer = data?.offers.find(o => o.id === values.get("offer"));
      if (!offer) throw new Error("Choose a merchant pack.");
      if (state.watches.some(w => w.offerId === offer.id)) throw new Error("You already watch this pack. Remove it to set a different target.");
      const targetPaise = parseRupees(String(values.get("target")));
      const product = data?.products.find(p => p.id === offer.product_id);
      const shop = data?.shops.find(s => s.id === offer.shop_id);
      commit({ ...state, watches: [...state.watches, { offerId: offer.id, label: `${product?.name ?? offer.product_id} · ${shop?.name ?? offer.shop_id} · ${formatQuantity(offer.package_quantity, product?.unit)}`, baselinePaise: offer.price_paise, lastPaise: offer.price_paise, targetPaise, packageQuantity: offer.package_quantity, packs: 1, confirmed: offer.price_source === "merchant" && Date.now() - Date.parse(offer.observed_at) >= -5000 && Date.now() - Date.parse(offer.observed_at) <= 900000 && offer.in_stock }] });
      setResult(null); setMessage("Price watch saved on this device. Only fresh, in-stock merchant observations trigger price alerts."); form.reset();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Unable to add watch."); }
  }
  function addExpiry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    const label = String(values.get("label")).trim(); const date = String(values.get("date"));
    if (!label || !Number.isFinite(Date.parse(date))) { setMessage("Enter a name and a valid expiry date/time."); return; }
    const kind = values.get("kind") === "offer" ? "offer" : "product";
    commit({ ...state, reminders: [...state.reminders, { id: crypto.randomUUID(), label, kind, expiresAt: new Date(date).toISOString() }] });
    setMessage("Reminder saved. Alerts appear within 3 days, within 24 hours, and after the date passes."); form.reset();
  }
  async function compare() {
    if (!data || !state.watches.length) return;
    setBusy(true); setResult(null); setMessage("");
    try {
      const quantities = new Map<string, number>();
      for (const watch of state.watches) {
        const offer = data.offers.find(o => o.id === watch.offerId);
        if (!offer) throw new Error("A watched pack was removed. Remove it from your list before comparing.");
        quantities.set(offer.product_id, (quantities.get(offer.product_id) ?? 0) + watch.packageQuantity * watch.packs);
      }
      const response = await fetch("/api/compare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [...quantities].map(([productId, requiredQuantity]) => ({ productId, requiredQuantity })), paymentMethod: "upi" }), signal: AbortSignal.timeout(15000) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error?.message ?? "Comparison failed.");
      setResult(body); setCheckedAt(new Date().toLocaleTimeString());
    } catch (err) { setMessage(err instanceof Error ? err.message : "Unable to compare."); }
    finally { setBusy(false); }
  }
  const summary = result ? savingsSummary(result, state.budgetPaise) : null;
  const unread = state.alerts.filter(a => !a.read).length;
  return <main id="main-content" className="page-shell savings-page">
    <header className="savings-hero">
      <GlowEffect mode="breathe" opacity={0.28} blur="stronger" duration={8} colors={["#059669", "#10b981", "#6ee7b7"]} />
      <div style={{ position: "relative", zIndex: 1 }}>
        <p className="eyebrow">Spend thoughtfully. Waste less.</p>
        <h1>Smart savings</h1>
        <p>Watch pack prices, keep your basket in budget, and remember dates that matter.</p>
      </div>
      <span className="savings-count"><AnimatedNumber value={unread} /> unread alerts</span>
    </header>
    <p className="small-note">Saved in this browser on this device. Checks and notifications run while this Savings page is open; no background push or account sync.</p>
    <p role="status">{message}</p>{!ready ? <p>Loading your saved watches…</p> : <>
    <div className="savings-columns">
      <Tilt rotationFactor={3.5}>
        <section className="live-card mp-spotlight-parent">
          <Spotlight size={240} color="rgba(16, 185, 129, 0.14)" />
          <h2>01 · Your savings plan</h2>
          <form onSubmit={e => { e.preventDefault(); try { const budgetPaise = parseRupees(String(new FormData(e.currentTarget).get("budget"))); commit({ ...state, budgetPaise }); setMessage("Budget saved."); } catch (err) { setMessage((err as Error).message); } }}><label>Basket budget (₹)<input name="budget" inputMode="decimal" defaultValue={(state.budgetPaise / 100).toString()} required /></label><button>Save budget</button></form>
          <p>Current budget: <strong>{money(state.budgetPaise)}</strong></p><p>Add watches below, then compare the required whole packs. UPI is selected for this estimate.</p>
          <Magnetic disabled={busy || !connected || !state.watches.length} intensity={0.22}>
            <button className="button-primary" disabled={busy || !connected || !state.watches.length} onClick={compare}>{busy ? "Comparing…" : "Find basket savings"}</button>
          </Magnetic>
          <Link href="/">Edit basket and payment method →</Link>
          {summary && result && <div className="live-receipt"><p className="live-price"><AnimatedMoney paise={summary.payablePaise} /></p><p>{money(Math.abs(summary.budgetRemainingPaise))} {summary.budgetRemainingPaise >= 0 ? "left in budget" : "over budget"}</p><p>{summary.splitSavingPaise === null ? "No complete one-shop option" : <><AnimatedMoney paise={summary.splitSavingPaise} /> saved versus the cheapest one-shop basket</>}</p><p>Instant discounts: {money(summary.instantPaise)} · future cashback: {money(summary.cashbackPaise)} (not deducted)</p><p>Checked {checkedAt}. Estimate includes verified stores: <strong>Live data Bengaluru.</strong> Recompare before buying.</p></div>}
        </section>
      </Tilt>
      <Tilt rotationFactor={3.5}>
        <section className="live-card mp-spotlight-parent">
          <Spotlight size={240} color="rgba(16, 185, 129, 0.14)" />
          <h2>02 · Price-drop alerts</h2><p role="status">{connected ? "Merchant catalogue connected · refreshes every 5 seconds" : error || "Connecting to merchant catalogue…"}</p>
          <form onSubmit={watch}><label>Watch a specific pack<select name="offer" required defaultValue=""><option value="" disabled>Select merchant pack</option>{data?.offers.map(o => <option key={o.id} value={o.id}>{data.products.find(p => p.id === o.product_id)?.name ?? o.product_id} · {data.shops.find(s => s.id === o.shop_id)?.name} · {o.package_quantity} {data.products.find(p => p.id === o.product_id)?.unit} · {money(o.price_paise)} {o.price_source === "demo_seed" ? "(demo seed)" : ""}</option>)}</select></label><label>Alert at or below (₹ per pack)<input name="target" inputMode="decimal" required placeholder="e.g. 65.00" /></label><button disabled={!connected || state.watches.length >= 100}>Watch price</button></form>
          {!data?.offers.length && <p>No merchant packs available. Reconnect or ask a merchant to publish their catalogue.</p>}
          {state.watches.map(w => { const o = data?.offers.find(o => o.id === w.offerId); const fresh = connected && o?.price_source === "merchant" && now > 0 && now - Date.parse(o.observed_at) >= -5000 && now - Date.parse(o.observed_at) <= 900000; return <article className="live-basket-line" key={w.offerId}><h3>{w.label}</h3><p>Target {money(w.targetPaise)} · last observed {money(o?.price_paise ?? w.lastPaise)}</p><p>{o?.price_source === "demo_seed" ? "Live Bengaluru base catalogue" : fresh ? "Fresh merchant observation" : "Stale or disconnected — price alerts paused"}{o && !o.in_stock ? " · Out of stock" : ""}</p>{o && <p className="small-note">Source: {o.price_source} · updated {new Date(o.observed_at).toLocaleString()}</p>}<label>Packs for savings comparison<input type="number" min="1" max="100" value={w.packs} onChange={e => { const packs = Number(e.target.value); if (Number.isInteger(packs) && packs > 0 && packs <= 100) { commit({ ...state, watches: state.watches.map(x => x.offerId === w.offerId ? { ...x, packs } : x) }); setResult(null); } }} /></label><button onClick={() => { commit({ ...state, watches: state.watches.filter(x => x.offerId !== w.offerId) }); setResult(null); }}>Remove watch</button></article>; })}
        </section>
      </Tilt>
      <Tilt rotationFactor={3.5}>
        <section className="live-card mp-spotlight-parent">
          <Spotlight size={240} color="rgba(16, 185, 129, 0.14)" />
          <h2>03 · Expiry reminders</h2><p>Enter the date from the product label or offer terms. The catalogue does not provide expiry dates; these reminders do not validate an offer or establish food safety.</p>
          <form onSubmit={addExpiry}><label>Reminder type<select name="kind"><option value="product">Grocery product date</option><option value="offer">Payment offer expiry</option></select></label><label>Product or offer name<input name="label" maxLength={100} required placeholder="e.g. Milk — opened pack" /></label><label>Expiry date and time (your device timezone)<input name="date" type="datetime-local" required /></label><button disabled={state.reminders.length >= 100}>Add reminder</button></form>
          {!state.reminders.length && <p>No dates tracked yet.</p>}{state.reminders.map(r => <article className="live-basket-line" key={r.id}><h3>{r.label}</h3><p>{r.kind === "offer" ? "Offer" : "Product"} · {now ? expiryStage(r.expiresAt, now) : "Checking date"}</p><p>{new Date(r.expiresAt).toLocaleString()} · entered by you</p><button onClick={() => commit({ ...state, reminders: state.reminders.filter(x => x.id !== r.id) })}>Remove reminder</button></article>)}
        </section>
      </Tilt>
      <Tilt rotationFactor={3.5}>
        <section className="live-card mp-spotlight-parent">
          <Spotlight size={240} color="rgba(16, 185, 129, 0.14)" />
          <h2>04 · Notifications</h2><button onClick={enableNotifications}>Enable browser notifications</button><button onClick={() => { notify.current = false; setNotificationStatus("Browser notifications off; in-app alerts remain enabled"); }}>Mute browser alerts</button><p role="status">{notificationStatus}</p><p className="small-note">Your browser may block notifications. No messages are sent outside this device.</p>
          <button disabled={!unread} onClick={() => commit({ ...state, alerts: state.alerts.map(a => ({ ...a, read: true })) })}>Mark all read</button><div aria-live="polite" className="sr-only">{unread} unread savings alerts</div>{!state.alerts.length && <p>No alerts yet. Price changes and approaching dates will appear here.</p>}{state.alerts.map(a => <article className={`saving-alert ${a.read ? "read" : ""}`} key={a.id}><p>{a.message}</p><small>{new Date(a.createdAt).toLocaleString()}</small>{!a.read && <button onClick={() => commit({ ...state, alerts: state.alerts.map(x => x.id === a.id ? { ...x, read: true } : x) })}>Mark read</button>}</article>)}
        </section>
      </Tilt>
    </div></>}
  </main>;
}
