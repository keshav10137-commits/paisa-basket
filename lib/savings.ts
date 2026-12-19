import type { PilotOfferRow } from "./pilot-catalog";
import type { CompareResponse } from "./types";
export type PriceWatch = { offerId: string; label: string; baselinePaise: number; lastPaise: number; targetPaise: number; packageQuantity: number; packs: number; confirmed?: boolean };
export type ExpiryReminder = { id: string; label: string; kind: "product" | "offer"; expiresAt: string };
export type SavingAlert = { id: string; message: string; createdAt: string; read: boolean };
export type SavingsState = { watches: PriceWatch[]; reminders: ExpiryReminder[]; alerts: SavingAlert[]; seen: string[]; budgetPaise: number };
export const emptySavings = (): SavingsState => ({ watches: [], reminders: [], alerts: [], seen: [], budgetPaise: 35000 });
export function parseRupees(input: string): number {
  if (!/^\d+(\.\d{1,2})?$/.test(input.trim())) throw new Error("Enter rupees with no more than two decimal places.");
  const [whole, fraction = ""] = input.trim().split(".");
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise < 0 || paise > 100_000_000) throw new Error("Amount is outside the supported range.");
  return paise;
}
export function expiryStage(expiresAt: string, now: number): "expired" | "today" | "soon" | "later" | "unknown" {
  const remaining = Date.parse(expiresAt) - now;
  if (!Number.isFinite(remaining)) return "unknown";
  if (remaining <= 0) return "expired";
  if (remaining <= 86400000) return "today";
  return remaining <= 3 * 86400000 ? "soon" : "later";
}
export function validDiscountTime(discount: { startsAt?: string; expiresAt?: string }, now: number) {
  const start = discount.startsAt === undefined ? -Infinity : Date.parse(discount.startsAt);
  const end = discount.expiresAt === undefined ? Infinity : Date.parse(discount.expiresAt);
  return start <= now && now < end;
}
export function advanceSavings(state: SavingsState, offers: PilotOfferRow[], now: number, connected: boolean): SavingsState {
  const alerts: SavingAlert[] = [];
  const seen = new Set(state.seen);
  function add(id: string, message: string) {
    if (seen.has(id)) return;
    seen.add(id); alerts.push({ id, message, createdAt: new Date(now).toISOString(), read: false });
  }
  const watches = state.watches.map(w => {
    const offer = offers.find(o => o.id === w.offerId);
    const age = offer ? now - Date.parse(offer.observed_at) : Infinity;
    if (!connected || !offer || offer.price_source !== "merchant" || !Number.isFinite(age) || age < -5000 || age > 15 * 60 * 1000 || !offer.in_stock || offer.package_quantity !== w.packageQuantity) return w;
    if (!w.confirmed) return { ...w, baselinePaise: offer.price_paise, lastPaise: offer.price_paise, confirmed: true };
    if (offer.price_paise < w.lastPaise) add(`drop:${w.offerId}:${offer.observed_at}`, `${w.label}: pack price dropped from ₹${(w.lastPaise / 100).toFixed(2)} to ₹${(offer.price_paise / 100).toFixed(2)}. Delivery and basket offers may change savings.`);
    if (offer.price_paise <= w.targetPaise && w.lastPaise > w.targetPaise) add(`target:${w.offerId}:${w.targetPaise}:${offer.observed_at}`, `${w.label}: your target price of ₹${(w.targetPaise / 100).toFixed(2)} has been reached. Recompare before buying.`);
    return offer.price_paise === w.lastPaise ? w : { ...w, lastPaise: offer.price_paise };
  });
  for (const reminder of state.reminders) {
    const stage = expiryStage(reminder.expiresAt, now);
    if (stage === "unknown" || stage === "later") continue;
    add(`expiry:${reminder.id}:${stage}`, `${reminder.label}: ${reminder.kind === "offer" ? "offer reminder" : "product date reminder"} ${stage === "expired" ? "has passed" : stage === "today" ? "is due within 24 hours" : "is due within 3 days"}. Date entered by you; check the original label or terms.`);
  }
  if (!alerts.length && watches.every((w, i) => w === state.watches[i])) return state;
  return { ...state, watches, alerts: [...alerts, ...state.alerts].slice(0, 100), seen: [...seen].slice(-1000) };
}
export function savingsSummary(result: CompareResponse, budgetPaise: number) {
  const cheapest = result.cheapestPayableNow.payableNowPaise;
  const oneShop = result.cheapestOneShop?.payableNowPaise;
  return { payablePaise: cheapest, budgetRemainingPaise: budgetPaise - cheapest, splitSavingPaise: oneShop === undefined ? null : Math.max(0, oneShop - cheapest), instantPaise: result.cheapestPayableNow.instantDiscountPaise, cashbackPaise: result.cheapestPayableNow.futureCashbackPaise };
}
export function restoreSavings(raw: string | null): SavingsState {
  try {
    const s = JSON.parse(raw ?? "null") as SavingsState;
    const amount = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000;
    if (!s || !amount(s.budgetPaise) || !Array.isArray(s.watches) || !Array.isArray(s.reminders) || !Array.isArray(s.alerts) || !Array.isArray(s.seen)) return emptySavings();
    return { budgetPaise: s.budgetPaise,
      watches: s.watches.filter(w => typeof w.offerId === "string" && typeof w.label === "string" && amount(w.baselinePaise) && amount(w.lastPaise) && amount(w.targetPaise) && Number.isSafeInteger(w.packageQuantity) && w.packageQuantity > 0 && Number.isInteger(w.packs) && w.packs > 0 && w.packs <= 100).slice(0, 100),
      reminders: s.reminders.filter(r => typeof r.id === "string" && typeof r.label === "string" && ["product", "offer"].includes(r.kind) && Number.isFinite(Date.parse(r.expiresAt))).slice(0, 100),
      alerts: s.alerts.filter(a => typeof a.id === "string" && typeof a.message === "string" && typeof a.read === "boolean" && Number.isFinite(Date.parse(a.createdAt))).slice(0, 100), seen: s.seen.filter(x => typeof x === "string").slice(-1000) };
  } catch { return emptySavings(); }
}
