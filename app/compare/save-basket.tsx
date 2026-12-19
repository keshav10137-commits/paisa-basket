"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { BasketRequestItem, PaymentMethod } from "@/lib/types";

export default function SaveBasket({ items, paymentMethod, eligible, budgetPaise }: {
  items: BasketRequestItem[];
  paymentMethod: PaymentMethod;
  eligible: boolean;
  budgetPaise: number | null;
}) {
  const [name, setName] = useState("My grocery basket");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNeedsSignIn(false);
    try {
      const response = await fetch("/api/baskets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, items, paymentMethod, upiOfferEligible: eligible, budgetPaise }),
      });
      const body = await response.json();
      if (response.status === 401) { setNeedsSignIn(true); return; }
      if (!response.ok) throw new Error(body.error ?? "Could not save this basket.");
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this basket.");
    } finally {
      setSaving(false);
    }
  }

  const returnTo = typeof window === "undefined" ? "/compare" : window.location.pathname + window.location.search;
  return <form className="save-basket panel" onSubmit={submit}>
    <label className="field-label" htmlFor="basket-name">Keep this basket</label>
    <div className="save-row"><input id="basket-name" value={name} maxLength={80} onChange={event => setName(event.target.value)} required /><button className="secondary-button" type="submit" disabled={saving || saved}>{saving ? "Saving…" : saved ? "Saved" : "Save basket"}</button></div>
    {saved && <p role="status">Saved. <Link href="/dashboard">View your baskets</Link></p>}
    {needsSignIn && <p role="status">Sign in to save this basket. <Link href={`/login?next=${encodeURIComponent(returnTo)}`}>Sign in or create an account</Link></p>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </form>;
}
