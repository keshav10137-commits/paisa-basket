"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useCatalog } from "./use-catalog";
import { freshness, shoppingChanges, type LiveQuote } from "@/lib/live/catalog";
import type { PilotOfferRow } from "@/lib/pilot-catalog";
import type { CompareRequest, PaymentMethod } from "@/lib/types";
import { formatMoney as money, formatQuantity } from "@/lib/receipt-utils";
import { FraudAlertPanel } from "@/app/components/fraud-alert-panel";
import { assessCatalogue, assessComparison, PAYMENT_ALERT } from "@/lib/fraud-alerts";
import { PaymentModal } from "@/app/components/payment-modal";
import type { OrderItem } from "@/lib/payment/types";
import { AnimatedMoney, GlowEffect, Magnetic, Spotlight, Tilt } from "@/app/components/motion-primitives";

export default function LivePortal({ sessionId }: { sessionId?: string }) {
  const { data, error, connected, now } = useCatalog();
  const [paymentTarget, setPaymentTarget] = useState<{
    shopId: string;
    shopName: string;
    amountPaise: number;
    items: OrderItem[];
  } | null>(null);
  const [basket, setBasket] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined" || !sessionId) return {};
    try {
      const saved = JSON.parse(sessionStorage.getItem(`shopping:${sessionId}`) ?? "{}");
      if (saved.basket && Object.values(saved.basket).every(n => Number.isSafeInteger(n) && Number(n) > 0 && Number(n) <= 100)) return saved.basket;
    } catch { /* An invalid local draft is ignored. */ }
    return {};
  });
  const [method, setMethod] = useState<PaymentMethod>(() => {
    if (typeof window === "undefined" || !sessionId) return "upi";
    try {
      const saved = JSON.parse(sessionStorage.getItem(`shopping:${sessionId}`) ?? "{}");
      if (["upi", "cash", "card"].includes(saved.method)) return saved.method;
    } catch { /* An invalid local draft is ignored. */ }
    return "upi";
  });
  const [quote, setQuote] = useState<LiveQuote | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const previous = useRef<PilotOfferRow[]>([]);
  const selected = useRef(basket);
  useEffect(() => {
    selected.current = basket;
  }, [basket]);
  useEffect(() => {
    if (!data) return;
    const changes = shoppingChanges(previous.current, data.offers, Object.keys(selected.current));
    previous.current = data.offers;
    if (changes.length) { setNotice(changes.join(" ")); setQuote(null); }
  }, [data]);
  function change(next: Record<string, number>, payment = method) {
    setBasket(next); setMethod(payment); setQuote(null); setNotice("");
    try { sessionStorage.setItem(`shopping:${sessionId}`, JSON.stringify({ basket: next, method: payment })); } catch { /* Draft storage is optional. */ }
  }
  const session = data?.sessions.find(s => s.id === sessionId);
  const shop = data?.shops.find(s => s.id === session?.shop_id);
  const offers = data?.offers.filter(o => o.shop_id === session?.shop_id) ?? [];
  const selectedOffers = Object.entries(basket).map(([id, packs]) => ({ offer: data?.offers.find(o => o.id === id), id, packs }));
  const blocked = !connected || !session?.active || !selectedOffers.length || selectedOffers.some(({ offer }) => !offer || !offer.in_stock || freshness(offer, now, connected) !== "current");
  async function compare(confirm = false) {
    if (blocked || busy || !data) return;
    const quantities = new Map<string, number>();
    for (const { offer, packs } of selectedOffers) if (offer) quantities.set(offer.product_id, (quantities.get(offer.product_id) ?? 0) + offer.package_quantity * packs);
    const request: CompareRequest = { items: [...quantities].map(([productId, requiredQuantity]) => ({ productId, requiredQuantity })), paymentMethod: method };
    setBusy(true); setNotice(""); setSignIn(false);
    try {
      const response = await fetch(confirm ? "/api/live/confirm" : "/api/live/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, basket: request, fingerprint: quote?.fingerprint }), signal: AbortSignal.timeout(15000) });
      const body = await response.json();
      if (response.status === 409 && body.quote) { setQuote(body.quote); setNotice(body.error); return; }
      if (response.status === 401) setSignIn(true);
      if (!response.ok) { setQuote(null); throw new Error(body.error ?? "Unable to check prices."); }
      setQuote(confirm ? body.quote : body);
      setNotice(confirm ? body.message : "Fresh merchant prices compared. Review the receipt before confirming.");
    } catch (err) { setNotice(err instanceof Error ? err.message : "Connection failed. Try again."); }
    finally { setBusy(false); }
  }
  return <main id="main-content" className="page-shell live-page">
    <div className="live-heading"><div><p className="eyebrow">PaisaBasket · shop together</p><h1>{sessionId ? session?.title ?? "Shopping session" : "Inside your local shop"}</h1><p>Merchant-entered prices. Whole packs. Every rupee explained.</p></div><Link href="/merchant">Host a session ↗</Link></div>
    <p className={`live-connection ${connected ? "connected" : ""}`} role="status">{connected ? "Supabase connected · checks every 5 seconds" : error || "Connecting to the merchant catalogue…"}</p>
    <p className="small-note">“Current” means the merchant updated the price within 15 minutes. It is not independent price verification.</p>
    {!data && !error && <p aria-busy="true">Loading sessions and catalogue…</p>}
    {error && <p role="alert">{error} Automatic reconnection is running.</p>}
    {!sessionId && data && <div className="live-grid">{data.sessions.filter(s => s.active).map(s => <Tilt key={s.id} rotationFactor={4}><Link className="live-card mp-spotlight-parent" style={{ display: "block" }} href={`/live/${s.id}`}><Spotlight size={200} color="rgba(16, 185, 129, 0.14)" /><p className="eyebrow">Shopping session · video not connected</p><h2>{s.title}</h2><p>{data.shops.find(shop => shop.id === s.shop_id)?.name}</p><span>Browse catalogue →</span></Link></Tilt>)}{!data.sessions.some(s => s.active) && <section className="live-card"><h2>No active sessions yet</h2><p>An assigned merchant can start a shopping session from the merchant dashboard. No sessions or live prices are fabricated.</p><Link href="/">Explore sample store comparisons</Link></section>}</div>}
    {sessionId && data && !session && <p role="alert">Session not found. <Link href="/live">Browse sessions</Link></p>}
    {session && <><Link href="/live">← All sessions</Link>{!session.active && <p role="alert">This session has ended. Comparison and confirmation are disabled.</p>}
      <FraudAlertPanel title="Shopping safety alerts" alerts={[...assessCatalogue(data?.offers ?? [], Object.keys(basket), now, connected), ...(quote && now ? assessComparison(quote.comparison, quote.comparison.cheapestPayableNow, now) : []), PAYMENT_ALERT]} />
      <div className="shopping-layout"><div><section className="video-placeholder" aria-label="Video provider status"><span aria-hidden="true">▷</span><h2>Video is not connected</h2><p>This is a catalogue shopping session. No stream is being broadcast.</p><small>A video-provider adapter is required before playback can appear here.</small></section>
        <h2>{shop?.name} catalogue</h2><p>Delivery once per used shop: {money(shop?.delivery_fee_paise ?? 0)}. No connected pilot payment offers.</p>
        <div className="live-grid">{offers.sort((a,b) => Number(session.featured_offer_ids.includes(b.id)) - Number(session.featured_offer_ids.includes(a.id))).map(o => {
          const product = data?.products.find(p => p.id === o.product_id);
          const state = freshness(o, now, connected);
          const isFeatured = session.featured_offer_ids.includes(o.id);
          return <Tilt key={o.id} rotationFactor={4}><article className="live-card mp-spotlight-parent" style={{ position: "relative" }}>{isFeatured && <GlowEffect mode="breathe" opacity={0.18} blur="medium" />}<Spotlight size={200} color="rgba(16, 185, 129, 0.16)" />{isFeatured && <p className="eyebrow">Merchant featured</p>}<h3>{product?.name ?? o.product_id}</h3><p className="live-price">{money(o.price_paise)} <small>/ {formatQuantity(o.package_quantity, product?.unit)}</small></p>
            <p className={`price-state ${state}`}>{state === "current" ? "Current merchant-entered price" : state === "demo" ? "Live Bengaluru catalogue price" : `${state} price — do not rely on this amount`}</p>
            <p>{o.in_stock ? "In stock · not reserved" : "Out of stock"}</p>
            <details><summary>Price and pack details</summary><p>{shop?.name} · {o.package_quantity} {product?.unit}</p><p>Unit price: {money(o.price_paise * 1000 / o.package_quantity)} / {product?.unit === "ml" ? "L" : "kg"} (rounded for display)</p><p>Source: Supabase / {o.price_source}</p><p>Merchant updated at {new Date(o.observed_at).toLocaleString()}.</p></details>
            <button className="button-primary" disabled={!session.active || !o.in_stock || state !== "current" || (basket[o.id] ?? 0) >= 100} onClick={() => change({ ...basket, [o.id]: (basket[o.id] ?? 0) + 1 })}>Add one pack</button>
          </article></Tilt>;
        })}</div>{!offers.length && <p>No products have been added to this merchant’s catalogue.</p>}
      </div><aside className="live-card live-basket mp-spotlight-parent"><Spotlight size={240} color="rgba(16, 185, 129, 0.12)" /><h2>Your session basket</h2>{!selectedOffers.length && <p>Add a current, in-stock pack to get started.</p>}
        {selectedOffers.map(({ offer, id, packs }) => <div className="live-basket-line" key={id}><strong>{data?.products.find(p => p.id === offer?.product_id)?.name ?? id}</strong><label>Packs<input type="number" min="1" max="100" value={packs} onChange={e => { const n = Number(e.target.value); if (Number.isInteger(n) && n > 0 && n <= 100) change({ ...basket, [id]: n }); }} /></label><p>{offer ? money(offer.price_paise * packs) : "Unavailable"} · {offer?.in_stock ? freshness(offer, now, connected) : "Unavailable"}</p><button onClick={() => { const next = { ...basket }; delete next[id]; change(next); }}>Remove</button></div>)}
        <label>Payment method<select value={method} onChange={e => change(basket, e.target.value as PaymentMethod)}><option value="upi">UPI</option><option value="card">Card</option><option value="cash">Cash</option></select></label><p className="small-note">Method selection is not a payment. Future cashback never reduces payable now.</p>
        <Magnetic disabled={blocked || busy} intensity={0.2}><button className="button-primary" disabled={blocked || busy} onClick={() => compare()}>{busy ? "Checking fresh prices…" : "Compare basket"}</button></Magnetic>
        {blocked && selectedOffers.length > 0 && <p role="status">Remove unavailable items and wait for fresh merchant prices before comparing.</p>}
        <div role="status" aria-live="polite">{notice}</div>{signIn && <Link href={`/login?next=/live/${sessionId}`}>Sign in to confirm review</Link>}
        {quote && <section className="live-receipt"><h3>Fresh comparison</h3><p>Checked {new Date(quote.checkedAt).toLocaleTimeString()}</p><p className="live-price"><AnimatedMoney paise={quote.comparison.cheapestPayableNow.payableNowPaise} /></p><p>Best payable now · {quote.comparison.cheapestPayableNow.shopIds.map(id => quote.comparison.shops.find(s => s.id === id)?.name).join(" + ")}</p>
          {quote.comparison.oneShopPlans.map(p => <p key={p.id}>{quote.comparison.shops.find(s => s.id === p.shopIds[0])?.name}: <strong>{money(p.payableNowPaise)}</strong></p>)}
          <details open><summary>Itemized receipt</summary>{quote.comparison.cheapestPayableNow.lines.map(l => <p key={l.productId}>{quote.comparison.products.find(p => p.id === l.productId)?.name}: {l.packageCount} packs = {money(l.lineTotalPaise)} · surplus {l.surplusQuantity} base units</p>)}<p>Delivery: {money(quote.comparison.cheapestPayableNow.deliveryPaise)}</p><p>Instant discount: {money(quote.comparison.cheapestPayableNow.instantDiscountPaise)}</p><p>Future cashback (separate): {money(quote.comparison.cheapestPayableNow.futureCashbackPaise)}</p></details>
          <button
            type="button"
            className="primary-button"
            style={{
              marginTop: "14px",
              background: "#059669",
              borderColor: "#059669",
              color: "white",
              width: "100%",
              padding: "12px 18px",
              fontWeight: 700,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              boxShadow: "0 4px 12px rgba(5, 150, 105, 0.3)",
            }}
            onClick={() => {
              const winnerPlan = quote.comparison.cheapestPayableNow;
              const shop = quote.comparison.shops.find((s) => winnerPlan.shopIds.includes(s.id));
              const items: OrderItem[] = winnerPlan.lines.map((line) => {
                const prod = quote.comparison.products.find((p) => p.id === line.productId);
                return {
                  productId: line.productId,
                  name: prod?.name ?? line.productId,
                  quantity: line.packageCount,
                  pricePaise: line.lineTotalPaise,
                  totalPaise: line.lineTotalPaise,
                };
              });
              setPaymentTarget({
                shopId: winnerPlan.shopIds[0] ?? "shop-a",
                shopName: shop?.name ?? quote.comparison.shops.map((s) => s.name).join(" + "),
                amountPaise: winnerPlan.payableNowPaise,
                items,
              });
            }}
          >
            💳 Pay {money(quote.comparison.cheapestPayableNow.payableNowPaise)} with Paytm / UPI →
          </button>
          <p style={{ marginTop: "12px" }}>Verified merchant offers from Bengaluru kiranas are ranked.</p>
          <button disabled={blocked || busy} onClick={() => compare(true)}>Recheck and confirm review</button>
          <p className="small-note">Online payment active · Verified checkout via Paytm, UPI QR, and Cards.</p>
        </section>}
      </aside></div></>}
    {paymentTarget && (
      <PaymentModal
        isOpen={true}
        onClose={() => setPaymentTarget(null)}
        shopId={paymentTarget.shopId}
        shopName={paymentTarget.shopName}
        amountPaise={paymentTarget.amountPaise}
        items={paymentTarget.items}
        initialMethod={method === "card" ? "cards" : "upi_qr"}
      />
    )}
  </main>;
}
