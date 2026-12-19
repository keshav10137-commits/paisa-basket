"use client";
import { useState } from "react";
import Link from "next/link";
import { useCatalog } from "../live/use-catalog";
import { freshness } from "@/lib/live/catalog";
export default function MerchantSessions({ shopId }: { shopId: string }) {
  const { data, error, connected, now } = useCatalog();
  const [title, setTitle] = useState("Shop with us");
  const [features, setFeatures] = useState<string[] | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const session = data?.sessions.find(s => s.shop_id === shopId && s.active);
  const selected = features ?? session?.featured_offer_ids ?? [];
  async function save(active: boolean) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/merchant/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shopId, title, featuredOfferIds: selected, ...(session ? { id: session.id, active } : {}) }), signal: AbortSignal.timeout(10000) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setMessage(active ? "Session saved. The public list will refresh within five seconds." : "Session ended.");
    } catch (err) { setMessage(err instanceof Error ? err.message : "Could not save session."); }
    finally { setBusy(false); }
  }
  return <section className="live-card"><h2>Shopping session</h2><p role="status">{connected ? "Catalogue connected · checked every 5 seconds" : error || "Connecting…"}</p><p>Video provider not connected. Starting a session opens your catalogue; it does not broadcast video.</p>
    <label>Session title<input maxLength={100} value={title} onChange={e => setTitle(e.target.value)} /></label>
    <fieldset><legend>Featured products from your shop</legend>{data?.offers.filter(o => o.shop_id === shopId).map(o => <label className="feature-choice" key={o.id}><input type="checkbox" checked={selected.includes(o.id)} onChange={e => setFeatures(e.target.checked ? [...selected, o.id] : selected.filter(id => id !== o.id))} />{data.products.find(p => p.id === o.product_id)?.name ?? o.product_id} · {freshness(o, now, connected)} · {o.in_stock ? "in stock" : "out of stock"}</label>)}</fieldset>
    <button className="button-primary" disabled={!connected || busy || !title.trim()} onClick={() => save(true)}>{busy ? "Saving…" : session ? "Update featured products" : "Start shopping session"}</button>{session && <><button disabled={busy || !connected} onClick={() => save(false)}>End session</button><Link href={`/live/${session.id}`}>Open customer session ↗</Link></>}
    <p role="status">{message}</p><p className="small-note">Save each actual price below to confirm it. Seed prices and prices older than 15 minutes cannot be purchased in the live portal.</p>
  </section>;
}
