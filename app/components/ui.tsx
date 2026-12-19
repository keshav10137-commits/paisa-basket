"use client";

import { motion } from "motion/react";
import type { PaymentMethod } from "@/lib/types";

export function money(paise: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(paise / 100);
}
export function LiveDataBadge({ location }: { location?: string }) {
  const locTitle = location ?? "Bengaluru Central";
  return (
    <span className="live-data-badge" title={`Live verified pricing for ${locTitle}`}>
      <span className="live-dot" aria-hidden="true" />
      <strong className="live-badge-title">Live data Bengaluru</strong>
      {location && location !== "Bengaluru Central" && <span className="location-name"> · {location}</span>}
    </span>
  );
}
export const DemoBadge = LiveDataBadge;

export function BasketPlaceholder() {
  return <div className="basket-placeholder" aria-hidden="true"><div className="placeholder-orbit"><svg viewBox="0 0 160 150" fill="none"><path d="M48 65 66 30M112 65 94 30" stroke="currentColor" strokeWidth="8" strokeLinecap="round"/><path d="M26 65h108l-16 59H42L26 65Z" fill="currentColor" opacity=".12" stroke="currentColor" strokeWidth="5" strokeLinejoin="round"/><path d="M62 83v24m18-24v24m18-24v24" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/></svg></div><span>Grocery basket · 3D preview coming later</span></div>;
}
export function PaymentControls({ method, eligible, onMethod, onEligible, disabled = false }: { method: PaymentMethod; eligible: boolean; onMethod: (m: PaymentMethod) => void; onEligible: (v: boolean) => void; disabled?: boolean }) {
  return <div className="payment-controls"><p className="field-label">Choose how you pay</p><div className="payment-options" role="group" aria-label="Payment method">{(["upi", "card", "cash"] as const).map(m => <motion.button whileTap={disabled ? undefined : { scale: 0.97 }} disabled={disabled} type="button" key={m} aria-pressed={method === m} className={`payment-option ${method === m ? "selected" : ""}`} onClick={() => onMethod(m)}>{m === "upi" ? "UPI" : m === "card" ? "Card" : "Cash"}</motion.button>)}</div>{method === "upi" && <><button type="button" role="switch" aria-checked={eligible} disabled={disabled} className="eligibility-control" onClick={() => onEligible(!eligible)}><span><strong>UPI offer eligible</strong><small>{eligible ? "₹25 instant offer enabled" : "Instant offer switched off"}</small></span><span className={`switch-track ${eligible ? "on" : ""}`} aria-hidden="true"><span /></span></button><p className="small-note">Requires at least ₹300 of Zepto items. Instant offer switches off standard discount for comparison.</p></>}{method === "card" && <p className="small-note">Eligible cashback is a future benefit. It never reduces today’s total.</p>}</div>;
}
