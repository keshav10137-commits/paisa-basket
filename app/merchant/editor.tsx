"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parsePricePaise } from "@/lib/merchant-prices";
import { money } from "@/app/components/ui";
import { Spotlight } from "@/app/components/motion-primitives";

export type MerchantOffer = {
  id: string;
  productName: string;
  unit: "g" | "ml";
  packageQuantity: number;
  pricePaise: number;
  inStock: boolean;
  priceSource: "demo_seed" | "merchant";
  observedAt: string;
  history: { pricePaise: number; inStock: boolean; source: string; observedAt: string }[];
};

function timestamp(value: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function OfferEditor({ offer }: { offer: MerchantOffer }) {
  const router = useRouter();
  const [price, setPrice] = useState((offer.pricePaise / 100).toFixed(2));
  const [inStock, setInStock] = useState(offer.inStock);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const pricePaise = parsePricePaise(price);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pricePaise === null) { setMessage("Enter a price in rupees with up to two decimal places."); return; }
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(`/api/merchant/offers/${encodeURIComponent(offer.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pricePaise, inStock }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not save the offer.");
      setMessage("Saved. Customer comparisons now use this price and stock status.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the offer.");
    } finally {
      setSaving(false);
    }
  }

  const size = offer.packageQuantity >= 1000
    ? `${offer.packageQuantity / 1000} ${offer.unit === "g" ? "kg" : "L"}`
    : `${offer.packageQuantity} ${offer.unit}`;
  return <article className="panel merchant-offer mp-spotlight-parent">
    <Spotlight size={200} color="rgba(16, 185, 129, 0.12)" />
    <div className="merchant-offer-head">
      <div><h3>{offer.productName}</h3><p className="small-note">One whole pack · {size}</p></div>
      <span className="small-note">{offer.priceSource === "merchant" ? `Merchant updated at ${timestamp(offer.observedAt)}` : "Live Bengaluru catalogue base"}</span>
    </div>
    <form onSubmit={save} className="merchant-offer-form">
      <label>Pack price (₹)<input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" autoComplete="off" aria-invalid={pricePaise === null} required /></label>
      <label className="merchant-stock"><input type="checkbox" checked={inStock} onChange={(event) => setInStock(event.target.checked)} /> In stock</label>
      <button type="submit" className="primary-button" disabled={saving || pricePaise === null}>{saving ? "Saving…" : "Save price and stock"}</button>
    </form>
    {message && <p role="status" className="small-note">{message}</p>}
    <details className="merchant-history"><summary>Price observation history</summary><ul>
      {offer.history.map((row, index) => <li key={`${row.observedAt}-${index}`}>{timestamp(row.observedAt)} · {money(row.pricePaise)} · {row.inStock ? "In stock" : "Out of stock"} · {row.source === "merchant" ? "Merchant entry" : "Live base rate"}</li>)}
    </ul></details>
  </article>;
}

export default function MerchantEditor({ shops }: { shops: { id: string; name: string; offers: MerchantOffer[] }[] }) {
  return <div className="merchant-shops">{shops.map((shop) => <section key={shop.id} aria-labelledby={`merchant-${shop.id}`}>
    <h2 id={`merchant-${shop.id}`}>{shop.name}</h2>
    <p className="muted">Only your assigned shop can be edited. Every save records a new observation.</p>
    <div className="merchant-offer-grid">{shop.offers.map((offer) => <OfferEditor key={offer.id} offer={offer} />)}</div>
  </section>)}</div>;
}
