"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useMemo } from "react";
import { motion } from "motion/react";
import type { CompareRequest, CompareResponse, ComparisonPlan, PaymentMethod, Shop } from "@/lib/types";
import { LiveDataBadge, money, PaymentControls } from "../components/ui";
import { LocationBar } from "../components/location-bar";
import { StoreMapView } from "../components/store-map-view";
import SaveBasket from "./save-basket";
import { PILOT_SHOP_ID } from "@/lib/pilot-catalog";
import {
  downloadFile,
  generateReceiptCsv,
  generateReceiptText,
  printReceiptWindow,
} from "@/lib/receipt-utils";
import { FraudAlertPanel } from "../components/fraud-alert-panel";
import { assessComparison } from "@/lib/fraud-alerts";
import { Basket3D } from "../components/basket-3d";
import { PaymentModal } from "../components/payment-modal";
import type { OrderItem } from "@/lib/payment/types";
import {
  AnimatedMoney,
  GlowEffect,
  Magnetic,
  Spotlight,
  Tilt,
} from "../components/motion-primitives";
import { trackGroceryEvent } from "@/lib/analytics/client";
import {
  bandCartValue,
  bandDiscountAmount,
  GROCERY_EVENTS,
} from "@/lib/analytics/events";

function quantity(n: number, unit: "g" | "ml" = "g") {
  if (n >= 1000) {
    const val = n / 1000;
    return `${Number.isInteger(val) ? val : val.toFixed(2)} ${unit === "g" ? "kg" : "L"}`;
  }
  return `${n} ${unit}`;
}

function shopNames(plan: ComparisonPlan, data: CompareResponse) {
  return plan.shopIds.map((id) => data.shops.find((s) => s.id === id)?.name ?? id).join(" + ");
}

function merchantTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function SourceNote({ shopId, data }: { shopId: string; data: CompareResponse }) {
  const shop = data.shops.find((s) => s.id === shopId);
  const dist = shop?.distanceKm !== undefined ? ` · ${shop.distanceKm} km away` : "";
  if (shopId === PILOT_SHOP_ID && data.pilotShopUpdatedAt) {
    return <span className="source-note">Merchant observations present · Last entry {merchantTime(data.pilotShopUpdatedAt)}{dist}</span>;
  }
  return <span className="source-note">Live Bengaluru verified pricing{dist}</span>;
}

function BudgetNote({ total, budget }: { total: number; budget: number | null }) {
  if (budget === null) return null;
  return (
    <p className={`budget-note ${total > budget ? "over" : ""}`}>
      {money(Math.abs(budget - total))} {total > budget ? "over" : "left in"} your {money(budget)} budget
    </p>
  );
}

function Receipt({
  plan,
  data,
  shop = null,
  paymentMethod = "upi",
  onPay,
}: {
  plan: ComparisonPlan;
  data: CompareResponse;
  shop?: Shop | null;
  paymentMethod?: PaymentMethod;
  onPay?: () => void;
}) {
  const storeName = shop?.name ?? plan.shopIds.map((id) => data.shops.find((s) => s.id === id)?.name ?? id).join(" + ");

  const relevantLines = shop ? plan.lines.filter((l) => l.shopId === shop.id) : plan.lines;
  const charge = shop ? plan.charges.find((c) => c.shopId === shop.id) : null;
  const itemsPaise = charge ? charge.itemsPaise : plan.itemsPaise;
  const deliveryPaise = charge ? charge.deliveryPaise : plan.deliveryPaise;
  const instantDiscountPaise = charge ? charge.instantDiscountPaise : plan.instantDiscountPaise;
  const payableNowPaise = charge ? charge.payableNowPaise : plan.payableNowPaise;

  const downloadTxt = () => {
    const text = generateReceiptText(plan, shop, data, paymentMethod);
    const fname = `${(shop?.id ?? "basket-quote")}-receipt.txt`;
    downloadFile(text, fname);
  };

  const downloadCsv = () => {
    const csv = generateReceiptCsv(plan, shop, data);
    const fname = `${(shop?.id ?? "basket-quote")}-invoice.csv`;
    downloadFile(csv, fname, "text/csv;charset=utf-8");
  };

  const printPdf = () => {
    printReceiptWindow(plan, shop, data, paymentMethod);
  };

  return (
    <div className="receipt">
      <div className="receipt-top">
        <div>
          <strong>{storeName}</strong>
          <small className="receipt-store-meta">Basket estimate · prices and stock may change before purchase</small>
        </div>
        <span className="receipt-badge">Comparison receipt</span>
      </div>
      {shop ? <SourceNote shopId={shop.id} data={data} /> : <span className="small-note">Live data Bengaluru. Merchant prices are labeled per item.</span>}

      <div className="receipt-actions-bar">
        {onPay && (
          <button
            type="button"
            className="receipt-download-btn primary"
            style={{ background: "#059669", borderColor: "#059669", color: "white", fontWeight: 700 }}
            title="Pay with Paytm or UPI"
            onClick={onPay}
          >
            💳 Pay with Paytm / UPI ({money(payableNowPaise)})
          </button>
        )}
        <button
          type="button"
          className="receipt-download-btn"
          title="Print or save comparison receipt"
          onClick={printPdf}
        >
          🖨️ Print / Save comparison
        </button>
        <button
          type="button"
          className="receipt-download-btn"
          title="Download text receipt file (.txt)"
          onClick={downloadTxt}
        >
          📄 Download .txt comparison
        </button>
        <button
          type="button"
          className="receipt-download-btn"
          title="Download itemized CSV spreadsheet"
          onClick={downloadCsv}
        >
          📊 Export CSV
        </button>
      </div>

      {relevantLines.map((line) => {
        const offer = data.offers.find((o) => o.id === line.offerId);
        const product = data.products.find((p) => p.id === line.productId);
        const unit = product?.unit ?? "g";
        const offerShop = data.shops.find((s) => s.id === line.shopId);
        return (
          <div className="receipt-line" key={line.productId}>
            <div>
              <strong>{product?.name ?? line.productId}</strong>
              <p>
                {line.packageCount} × {quantity(offer?.packageQuantity ?? 0, unit)} at {money(offer?.pricePaise ?? 0)} per pack
              </p>
              <p>
                Need {quantity(line.requiredQuantity, unit)} · Buy {quantity(line.purchasedQuantity, unit)}
              </p>
              <p>{offerShop?.name}</p>
              <p className="small-note">{data.pilotPriceSources?.find((source) => source.offerId === line.offerId)?.source === "merchant"
                ? `Merchant updated at ${merchantTime(data.pilotPriceSources.find((source) => source.offerId === line.offerId)!.observedAt)} · merchant entered`
                : "Live Bengaluru verified pricing"}</p>
              {line.surplusQuantity > 0 && (
                <span className="surplus-tag">+{quantity(line.surplusQuantity, unit)} surplus</span>
              )}
            </div>
            <strong className="price">{money(line.lineTotalPaise)}</strong>
          </div>
        );
      })}

      <div className="receipt-totals">
        <div>
          <span>Items subtotal</span>
          <strong>{money(itemsPaise)}</strong>
        </div>
        {shop ? (
          <div>
            <span>{shop.name} delivery · once</span>
            <strong>{money(deliveryPaise)}</strong>
          </div>
        ) : (
          plan.charges.map((c) => (
            <div key={c.shopId}>
              <span>{data.shops.find((s) => s.id === c.shopId)?.name} delivery · once</span>
              <strong>{money(c.deliveryPaise)}</strong>
            </div>
          ))
        )}
        <div className="discount-line">
          <span>Eligible instant discount</span>
          <strong>−{money(instantDiscountPaise)}</strong>
        </div>
        <div className="receipt-total">
          <strong>Payable now</strong>
          <strong><AnimatedMoney paise={payableNowPaise} /></strong>
        </div>
      </div>
      {plan.futureCashbackPaise > 0 && (
        <div className="info-box">
          <strong>{money(plan.futureCashbackPaise)} future cashback</strong>
          <p>Not deducted from the amount paid today.</p>
        </div>
      )}
    </div>
  );
}

export default function CompareView({
  initialRequest,
  initialEligible,
  budgetPaise,
}: {
  initialRequest: CompareRequest;
  initialEligible: boolean;
  budgetPaise: number | null;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<PaymentMethod>(initialRequest.paymentMethod);
  const [eligible, setEligible] = useState(initialEligible);
  const [attempt, setAttempt] = useState(0);
  const [shopFilter, setShopFilter] = useState("");
  const [result, setResult] = useState<{
    key: string;
    data: CompareResponse | null;
    error: string | null;
  } | null>(null);
  const [checkedClock, setCheckedClock] = useState(0);
  useEffect(() => {
    const firstCheck = setTimeout(() => setCheckedClock(Date.now()), 0);
    const timer = setInterval(() => setCheckedClock(Date.now()), 30_000);
    return () => { clearTimeout(firstCheck); clearInterval(timer); };
  }, []);

  const requestBody = JSON.stringify({
    items: initialRequest.items,
    paymentMethod: method === "upi" && !eligible ? "cash" : method,
  });
  const key = `${requestBody}:${attempt}`;
  const empty = initialRequest.items.length === 0;
  const loading = !empty && result?.key !== key;
  const data = !loading ? result?.data : null;
  const error = !loading ? result?.error : null;

  useEffect(() => {
    if (empty) return;
    const controller = new AbortController();
    fetch("/api/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: requestBody,
      signal: controller.signal,
    })
      .then(async (response) => {
        const rawText = await response.text();
        let body: { error?: { message?: string } } | CompareResponse | null = null;
        try {
          body = rawText ? (JSON.parse(rawText) as { error?: { message?: string } } | CompareResponse) : null;
        } catch {
          throw new Error(
            response.ok
              ? "Comparison response could not be read. Please try again."
              : `Comparison server returned an unexpected response (${response.status}).`,
          );
        }
        if (!response.ok || !body || !("cheapestPayableNow" in body)) {
          const msg = body && "error" in body ? body.error?.message : undefined;
          throw new Error(msg ?? "We couldn’t compare this basket. Please try again.");
        }
        if (!controller.signal.aborted) {
          setResult({ key, data: body, error: null });
          trackGroceryEvent(
            GROCERY_EVENTS.COMPARISON_VIEWED,
            {
              product_count: body.cheapestPayableNow.lines.length,
              retailer_id: body.cheapestPayableNow.shopIds[0],
              cart_value_band: bandCartValue(body.cheapestPayableNow.payableNowPaise),
              discount_amount_band: bandDiscountAmount(body.cheapestPayableNow.instantDiscountPaise),
              payment_method: method,
              page_name: "/compare",
              feature_name: "basket_comparison",
            },
            { dedupeKey: key },
          );
        }
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setResult({
            key,
            data: null,
            error: reason instanceof Error ? reason.message : "Comparison failed. Please try again.",
          });
        }
      });
    return () => controller.abort();
  }, [requestBody, key, empty, method]);

  const planKey = data?.cheapestPayableNow ? `${data.cheapestPayableNow.id}:${method}:${eligible}` : null;
  const [explanationMap, setExplanationMap] = useState<Record<string, { text: string; source: "groq" | "fallback" }>>({});

  useEffect(() => {
    if (!data?.cheapestPayableNow || !planKey) return;
    let active = true;
    const controller = new AbortController();

    const runnerUpPlan = data.oneShopPlans.find((p) => p.id !== data.cheapestPayableNow.id);
    const relevantPlans = runnerUpPlan ? [data.cheapestPayableNow, runnerUpPlan] : [data.cheapestPayableNow];
    const neededShopIds = new Set(relevantPlans.flatMap((p) => p.shopIds));
    const neededProductIds = new Set(data.cheapestPayableNow.lines.map((l) => l.productId));
    const explainPayload: CompareResponse = {
      ...data,
      products: data.products.filter((p) => neededProductIds.has(p.id)),
      shops: data.shops.filter((s) => neededShopIds.has(s.id)),
      offers: [],
      oneShopPlans: runnerUpPlan ? [data.cheapestPayableNow, runnerUpPlan] : data.oneShopPlans.slice(0, 2),
    };

    fetch("/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ result: explainPayload }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = await res.json();
        if (!active) return;
        if (body.explanation) {
          setExplanationMap((prev) => ({
            ...prev,
            [planKey]: { text: body.explanation, source: body.source ?? "groq" },
          }));
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          console.warn("Could not fetch Groq explanation:", err);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [data, planKey]);

  const explanation = planKey ? explanationMap[planKey]?.text ?? null : null;
  const explanationSource = planKey ? explanationMap[planKey]?.source ?? null : null;
  const explanationLoading = Boolean(planKey && !explanation);


  const editParams = new URLSearchParams({
    items: initialRequest.items.map((i) => i.productId).join(","),
    payment: method,
    eligible: eligible ? "on" : "off",
    budget: budgetPaise === null ? "" : String(budgetPaise / 100),
  });
  for (const item of initialRequest.items) editParams.set(item.productId, String(item.requiredQuantity));

  const winner = data?.cheapestPayableNow;
  const warnings = data && winner ? [...new Set([...data.warnings, ...winner.warnings])] : [];

  const [paymentTarget, setPaymentTarget] = useState<{
    shopId: string;
    shopName: string;
    amountPaise: number;
    items: OrderItem[];
  } | null>(null);
  const [cartBusyShopId, setCartBusyShopId] = useState<string | null>(null);
  const [cartNotice, setCartNotice] = useState<string | null>(null);

  const movePlanToCart = async (plan: ComparisonPlan, replaceCart = false) => {
    const targetShopId = plan.shopIds[0];
    if (!targetShopId) return;
    setCartBusyShopId(targetShopId);
    setCartNotice(null);
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopId: targetShopId,
          lines: plan.lines.map((l) => ({ offerId: l.offerId, quantity: l.packageCount })),
          replaceCart,
          paymentMethod: method,
          upiOfferEligible: eligible,
        }),
      });
      if (res.status === 401) {
        router.push("/login?next=/cart");
        return;
      }
      if (res.status === 409 && !replaceCart) {
        if (window.confirm("Your cart currently has items from another store. Replace it with this store's basket?")) {
          await movePlanToCart(plan, true);
        }
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? "Could not add basket to cart.");
      }
      trackGroceryEvent(GROCERY_EVENTS.RETAILER_SELECTED, {
        retailer_id: targetShopId,
        product_count: plan.lines.length,
        cart_value_band: bandCartValue(plan.payableNowPaise),
        selection_source: "compare",
        page_name: "/compare",
        feature_name: "basket_comparison",
      });
      trackGroceryEvent(GROCERY_EVENTS.ADD_TO_CART, {
        retailer_id: targetShopId,
        product_count: plan.lines.reduce((sum, l) => sum + l.packageCount, 0),
        cart_value_band: bandCartValue(plan.payableNowPaise),
        discount_amount_band: bandDiscountAmount(plan.instantDiscountPaise),
        replace_cart: replaceCart,
        page_name: "/compare",
        feature_name: "basket_comparison",
      });
      router.push("/cart");
    } catch (err) {
      setCartNotice(err instanceof Error ? err.message : "Could not add basket to cart.");
    } finally {
      setCartBusyShopId(null);
    }
  };

  const buildOrderItems = (planLines: { productId: string; purchasedQuantity: number; lineTotalPaise: number; offerId: string }[]): OrderItem[] => {
    if (!data) return [];
    return planLines.map((l) => {
      const product = data.products.find((p) => p.id === l.productId);
      const offer = data.offers.find((o) => o.id === l.offerId);
      return {
        productId: l.productId,
        name: product?.name ?? l.productId,
        quantity: l.purchasedQuantity,
        unit: product?.unit,
        pricePaise: offer?.pricePaise ?? 0,
        totalPaise: l.lineTotalPaise,
      };
    });
  };

  const filteredOneShopPlans = useMemo(() => {
    if (!data) return [];
    const seenKeys = new Set<string>();
    const uniquePlans: ComparisonPlan[] = [];
    for (const plan of data.oneShopPlans) {
      const planKey = `${plan.shopIds[0] ?? ""}:${plan.id}`;
      if (!seenKeys.has(planKey)) {
        seenKeys.add(planKey);
        uniquePlans.push(plan);
      }
    }

    if (!shopFilter.trim()) return uniquePlans;
    const query = shopFilter.toLowerCase();
    return uniquePlans.filter((plan) => {
      const shop = data.shops.find((s) => s.id === plan.shopIds[0]);
      return (
        shop?.name.toLowerCase().includes(query) ||
        shop?.id.toLowerCase().includes(query) ||
        shop?.address?.toLowerCase().includes(query)
      );
    });
  }, [data, shopFilter]);

  return (
    <main id="main-content" className="page-shell results-page">
      <LocationBar mapAnchorId="store-map" />
      <Link className="back-link" href={`/?${editParams}#basket`}>
        ← Edit basket
      </Link>
      <div className="section-heading results-heading">
        <div>
          <p className="eyebrow">Your basket, explained</p>
          <h1>Every cost.<br />Nothing hidden.</h1>
          <p className="muted">Compare live store offers with itemized delivery. Merchant observations are labeled separately.</p>
        </div>
        <LiveDataBadge location="Bengaluru Central" />
      </div>

      <div className="comparison-controls panel mp-spotlight-parent">
        <Spotlight size={260} color="rgba(16, 185, 129, 0.1)" />
        <PaymentControls method={method} eligible={eligible} onMethod={setMethod} onEligible={setEligible} />
        <div className="basket-summary">
          <p className="eyebrow">Your list ({initialRequest.items.length} items)</p>
          <p>
            {initialRequest.items
              .map((i) => {
                const prod = data?.products.find((p) => p.id === i.productId);
                const name = prod?.name ?? i.productId;
                const unit = prod?.unit ?? "g";
                return `${name} · ${quantity(i.requiredQuantity, unit)}`;
              })
              .join(" / ") || "No items yet"}
          </p>
          <p className="small-note">Whole packages only · delivery once per shop</p>
          <Link
            href={`/zepto?q=${encodeURIComponent(
              data?.products.find((p) => p.id === initialRequest.items[0]?.productId)?.name ??
                initialRequest.items[0]?.productId ??
                "",
            )}`}
            className="text-button"
            style={{ padding: "4px 0", minHeight: "32px" }}
          >
            ⚡ Check live Zepto MCP prices &amp; cart →
          </Link>
        </div>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {loading
          ? "Comparing the complete sample catalogue and merchant entries."
          : winner && data
          ? `${shopNames(winner, data)} wins. Payable now ${money(winner.payableNowPaise)}.`
          : ""}
      </div>

      <div aria-busy={loading}>
        {loading && (
          <section className="status-panel">
            <span className="loading-dot" aria-hidden="true" />
            <h2>Doing the whole-basket maths…</h2>
            <p>Checking whole packs, delivery and eligible discounts for every store.</p>
          </section>
        )}

        {empty && (
          <section className="status-panel">
            <h2>Your basket is empty</h2>
            <p>Add your essentials to see a complete comparison.</p>
            <Link className="primary-button" href="/#basket">
              Build a basket →
            </Link>
          </section>
        )}

        {error && (
          <section className="status-panel form-error" role="alert">
            <h2>We couldn’t compare this basket</h2>
            <p>{error}</p>
            <div className="action-row">
              <button className="primary-button" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
              <Link className="secondary-button" href={`/?${editParams}#basket`}>
                Edit quantities
              </Link>
            </div>
          </section>
        )}

        {data && winner && (() => {
          const runnerUpPlan = data.oneShopPlans.find((p) => p.id !== winner.id);
          const savingsVsRunnerUp =
            runnerUpPlan && runnerUpPlan.payableNowPaise > winner.payableNowPaise
              ? runnerUpPlan.payableNowPaise - winner.payableNowPaise
              : 0;
          return (
          <>
            <Tilt rotationFactor={3.5}>
              <div className="mp-glow-wrapper">
                <GlowEffect
                  mode="rotate"
                  duration={10}
                  opacity={0.32}
                  blur="strong"
                  colors={["#065f46", "#059669", "#10b981", "#a7f3d0"]}
                />
                <section className="winner-card mp-spotlight-parent">
                  <Spotlight size={320} color="rgba(16, 185, 129, 0.22)" />
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "8px" }}>
                      <p className="eyebrow" style={{ margin: 0 }}>Lowest total payable right now</p>
                      {(savingsVsRunnerUp > 0 || winner.instantDiscountPaise > 0) && (
                        <span className="best-deal-pill">
                          ✨ {savingsVsRunnerUp > 0 ? (
                            <>Save <AnimatedMoney paise={savingsVsRunnerUp} highlightOnChange={false} /> vs next best</>
                          ) : (
                            <>Includes <AnimatedMoney paise={winner.instantDiscountPaise} highlightOnChange={false} /> instant savings</>
                          )}
                        </span>
                      )}
                    </div>
                    <h2>{shopNames(winner, data)}</h2>
                    <div className="winner-price">
                      <AnimatedMoney paise={winner.payableNowPaise} />
                    </div>
                {(() => {
                  const winningShop = data.shops.find((s) => winner.shopIds.includes(s.id));
                  if (winningShop?.distanceKm !== undefined) {
                    return (
                      <div className="store-pills-row" style={{ margin: "8px 0 12px" }}>
                        <span className="distance-pill">📍 {winningShop.distanceKm} km away</span>
                        <span className="eta-pill">⚡ ~{winningShop.deliveryEtaMin} mins delivery</span>
                        {winningShop.locality && (
                          <span className="small-note" style={{ margin: 0, fontWeight: 600 }}>
                            {winningShop.locality}
                          </span>
                        )}
                      </div>
                    );
                  }
                  return null;
                })()}
                <p>All required items. Delivery and eligible instant savings included.</p>
                <BudgetNote total={winner.payableNowPaise} budget={budgetPaise} />

                {explanationLoading && (
                  <div className="explanation-box loading">
                    <span className="sparkle-icon" aria-hidden="true">✨</span>
                    <span>Generating Groq explanation…</span>
                  </div>
                )}

                {explanation && (
                  <motion.div
                    className="explanation-box"
                    role="region"
                    aria-label="Groq explanation"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="explanation-header">
                      <span className="sparkle-icon" aria-hidden="true">✨</span>
                      <strong>Why this basket won</strong>
                      {explanationSource === "groq" ? (
                        <span className="groq-pill">Groq AI</span>
                      ) : (
                        <span className="groq-pill fallback">Summary</span>
                      )}
                    </div>
                    <p className="explanation-text">{explanation}</p>
                  </motion.div>
                )}
                <div style={{ display: "flex", gap: "12px", marginTop: "16px", flexWrap: "wrap", alignItems: "center" }}>
                  <Magnetic intensity={0.25}>
                    <button
                      type="button"
                      className="primary-button"
                      style={{
                        minHeight: "48px",
                        padding: "12px 24px",
                        fontSize: "15px",
                        fontWeight: 700,
                        background: "linear-gradient(135deg, #047857, #10b981)",
                        borderColor: "#059669",
                        color: "white",
                        boxShadow: "0 6px 18px rgba(5, 150, 105, 0.35)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "8px",
                        cursor: "pointer",
                      }}
                      onClick={() => {
                        const shop = data?.shops.find((s) => s.id === winner.shopIds[0]);
                        setPaymentTarget({
                          shopId: winner.shopIds[0],
                          shopName: shop?.name ?? shopNames(winner, data),
                          amountPaise: winner.payableNowPaise,
                          items: buildOrderItems(winner.lines),
                        });
                      }}
                    >
                      💳 Pay {money(winner.payableNowPaise)} with Paytm / UPI →
                    </button>
                  </Magnetic>
                  <Magnetic intensity={0.18}>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ minHeight: "44px", padding: "10px 18px", fontSize: "14px" }}
                      onClick={() => printReceiptWindow(winner, null, data, method)}
                    >
                      🖨️ Print / Save comparison
                    </button>
                  </Magnetic>
                  <Magnetic intensity={0.18}>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ minHeight: "44px", padding: "10px 18px", fontSize: "14px" }}
                      onClick={() => {
                        const txt = generateReceiptText(winner, null, data, method);
                        downloadFile(txt, "cheapest-basket-receipt.txt");
                      }}
                    >
                      📄 Download .txt comparison
                    </button>
                  </Magnetic>
                </div>
                <div style={{ marginTop: "10px", display: "flex", alignItems: "center", gap: "6px" }}>
                  <span className="live-dot" style={{ width: 6, height: 6 }} aria-hidden="true" />
                  <span className="small-note" style={{ color: "#065f46", fontWeight: 600 }}>
                    Online payment active · Verified checkout via Paytm, Google Pay, PhonePe, and Cards
                  </span>
                </div>
              </div>
              <Basket3D
                shopId={winner?.shopIds[0]}
                shopName={winner && data ? shopNames(winner, data) : undefined}
              />
                </section>
              </div>
            </Tilt>

            <p className="source-line">
              Price source: <strong>Live Bengaluru catalogue with verified merchant entries</strong> · {data.shops.length} stores. <LiveDataBadge />
              {data.pilotShopUpdatedAt && <span className="source-note"> Merchant entered at {merchantTime(data.pilotShopUpdatedAt)}.</span>}
            </p>
            <FraudAlertPanel alerts={[...(checkedClock ? assessComparison(data, winner, checkedClock) : [])]} />

            <SaveBasket key={`${method}:${eligible}`} items={initialRequest.items} paymentMethod={method} eligible={eligible} budgetPaise={budgetPaise} />

            <section className="stores-section" aria-labelledby="store-title">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">The full picture ({data.shops.length} Stores)</p>
                  <h2 id="store-title">Compare shop totals and receipts</h2>
                </div>
                <p className="small-note">
                  {data.cheapestOneShop
                    ? `Cheapest one-shop basket: ${shopNames(data.cheapestOneShop, data)} · ${money(
                        data.cheapestOneShop.payableNowPaise
                      )}`
                    : "No one-shop option covers the complete basket."}
                </p>
              </div>

              <div className="shop-filter-bar">
                <input
                  type="search"
                  placeholder="Filter catalogue stores"
                  value={shopFilter}
                  onChange={(e) => setShopFilter(e.target.value)}
                  aria-label="Filter stores"
                />
                <span className="shop-count-badge">
                  Showing {filteredOneShopPlans.length} of {data.oneShopPlans.length} stores with complete baskets
                </span>
              </div>

              {cartNotice && (
                <p className="form-error" role="alert" style={{ marginBottom: "12px" }}>
                  {cartNotice}
                </p>
              )}

              <div className="store-grid">
                {filteredOneShopPlans.map((plan, idx) => {
                  const shop = data.shops.find((s) => s.id === plan.shopIds[0]) ?? null;
                  const cardKey = `${plan.shopIds[0] ?? "shop"}-${plan.id}-${idx}`;
                  const isBest = plan.id === winner.id;
                  const cardInner = (
                    <article className={`shop-card mp-spotlight-parent ${isBest ? "best" : ""}`}>
                      <Spotlight
                        size={isBest ? 240 : 190}
                        color={isBest ? "rgba(16, 185, 129, 0.22)" : "rgba(16, 185, 129, 0.11)"}
                      />
                      <div className="section-heading">
                        <div>
                          <h3>{shopNames(plan, data)}</h3>
                          {shop && <SourceNote shopId={shop.id} data={data} />}
                        </div>
                        {isBest ? (
                          <span className="best-deal-pill">✓ Best total</span>
                        ) : (
                          <span className="card-label">Full basket</span>
                        )}
                      </div>
                      {shop?.distanceKm !== undefined && (
                        <div className="store-pills-row" style={{ margin: "6px 0 10px" }}>
                          <span className="distance-pill">📍 {shop.distanceKm} km away</span>
                          <span className="eta-pill">⚡ ~{shop.deliveryEtaMin} mins</span>
                          {shop.locality && <span className="small-note" style={{ margin: 0, fontWeight: 600 }}>{shop.locality}</span>}
                        </div>
                      )}
                      <div className="store-price">
                        <AnimatedMoney paise={plan.payableNowPaise} />
                      </div>
                      <p className="equation">
                        {money(plan.itemsPaise)} items + {money(plan.deliveryPaise)} delivery
                        {plan.instantDiscountPaise > 0
                          ? ` − ${money(plan.instantDiscountPaise)} instant`
                          : " · no instant discount"}
                      </p>
                      <BudgetNote total={plan.payableNowPaise} budget={budgetPaise} />

                      {/* Explicit download action buttons for this shop */}
                      <div className="shop-bill-download-row">
                        {shop?.lat && shop?.lng && (
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&origin=12.9716,77.5946&destination=${shop.lat},${shop.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shop-bill-btn"
                            title={`Get directions to ${shop?.name ?? "this store"} in Google Maps`}
                          >
                            🧭 Map
                          </a>
                        )}
                        <button
                          type="button"
                          className="shop-bill-btn"
                          style={{ background: "#0d6e4e", color: "white", borderColor: "#0d6e4e", fontWeight: 700 }}
                          disabled={cartBusyShopId === (shop?.id ?? plan.shopIds[0])}
                          onClick={() => movePlanToCart(plan)}
                          title={`Add ${shop?.name ?? "this store"} basket to Cart for checkout`}
                        >
                          {cartBusyShopId === (shop?.id ?? plan.shopIds[0]) ? "Adding…" : "🛒 Add to Cart"}
                        </button>
                        <button
                          type="button"
                          className="shop-bill-btn"
                          style={{ background: "#ecfdf5", color: "#065f46", borderColor: "#a7f3d0", fontWeight: 700 }}
                          onClick={() => {
                            setPaymentTarget({
                              shopId: shop?.id ?? plan.shopIds[0] ?? "shop",
                              shopName: shop?.name ?? shopNames(plan, data),
                              amountPaise: plan.payableNowPaise,
                              items: buildOrderItems(plan.lines),
                            });
                          }}
                          title={`Pay online for ${shop?.name ?? "this store"} with Paytm, GPay or UPI`}
                        >
                          💳 Pay Online
                        </button>
                        <button
                          type="button"
                          className="shop-bill-btn"
                          onClick={() => printReceiptWindow(plan, shop, data, method)}
                          title={`Print comparison receipt for ${shop?.name ?? "this store"}`}
                        >
                          🖨️ Print receipt
                        </button>
                        <button
                          type="button"
                          className="shop-bill-btn"
                          onClick={() => {
                            const txt = generateReceiptText(plan, shop, data, method);
                            downloadFile(txt, `${(shop?.id ?? "shop")}-bill.txt`);
                          }}
                          title={`Download text comparison for ${shop?.name ?? "this store"}`}
                        >
                          📥 Download .txt
                        </button>
                        <button
                          type="button"
                          className="shop-bill-btn"
                          onClick={() => {
                            const csv = generateReceiptCsv(plan, shop, data);
                            downloadFile(csv, `${(shop?.id ?? "shop")}-items.csv`, "text/csv;charset=utf-8");
                          }}
                          title={`Export CSV for ${shop?.name ?? "this store"}`}
                        >
                          📊 Export CSV
                        </button>
                      </div>

                      <p className="small-note">
                        {plan.lines
                          .filter((l) => l.surplusQuantity > 0)
                          .map((l) => {
                            const prod = data.products.find((p) => p.id === l.productId);
                            return `${quantity(l.surplusQuantity, prod?.unit ?? "g")} extra ${prod?.name?.toLowerCase() ?? l.productId}`;
                          })
                          .join(" · ") || "No surplus quantities"}
                      </p>
                      {plan.futureCashbackPaise > 0 && (
                        <p className="cashback-note">
                          {money(plan.futureCashbackPaise)} future cashback · not deducted today
                        </p>
                      )}
                      <details>
                        <summary>View itemized shop estimate</summary>
                        <Receipt
                          plan={plan}
                          data={data}
                          shop={shop}
                          paymentMethod={method}
                          onPay={() => {
                            setPaymentTarget({
                              shopId: shop?.id ?? plan.shopIds[0] ?? "shop",
                              shopName: shop?.name ?? shopNames(plan, data),
                              amountPaise: plan.payableNowPaise,
                              items: buildOrderItems(plan.lines),
                            });
                          }}
                        />
                      </details>
                    </article>
                  );
                  return (
                    <Tilt key={cardKey} rotationFactor={4}>
                      {isBest ? (
                        <div className="mp-glow-wrapper" style={{ borderRadius: "24px" }}>
                          <GlowEffect
                            mode="breathe"
                            opacity={0.28}
                            blur="medium"
                            duration={7}
                            colors={["#059669", "#10b981", "#6ee7b7"]}
                          />
                          {cardInner}
                        </div>
                      ) : (
                        cardInner
                      )}
                    </Tilt>
                  );
                })}

                {data.shops
                  .filter((shop) => !data.oneShopPlans.some((p) => p.shopIds.includes(shop.id)))
                  .filter((shop) => !shopFilter || shop.name.toLowerCase().includes(shopFilter.toLowerCase()))
                  .map((shop, idx) => (
                    <article className="shop-card" key={`unfulfilled-${shop.id}-${idx}`}>
                      <h3>{shop.name}</h3>
                      <SourceNote shopId={shop.id} data={data} />
                      <p>Cannot fulfil the complete basket.</p>
                      <p className="small-note">Excluded from one-shop ranking.</p>
                    </article>
                  ))}
              </div>
            </section>

            {/* Bengaluru Store Mapping and Coverage */}
            <div id="store-map">
              <StoreMapView shops={data.shops} userLocation={data.location} />
            </div>

            <div className="result-grid">
              <Tilt rotationFactor={3}>
                <section id="receipt" className="panel receipt-panel mp-spotlight-parent">
                  <Spotlight size={260} color="rgba(16, 185, 129, 0.1)" />
                  <p className="eyebrow">Show your working</p>
                  <h2>Your itemized comparison receipt</h2>
                  <p className="muted">Whole packs. Every charge. Instant download for each shop.</p>
                  <Receipt plan={winner} data={data} paymentMethod={method} />
                </section>
              </Tilt>

              <Tilt rotationFactor={3}>
                <section id="reality-check" className="panel reality-panel mp-spotlight-parent">
                  <Spotlight size={260} color="rgba(16, 185, 129, 0.1)" />
                <p className="eyebrow">Before you choose</p>
                <h2>Deal Reality Check</h2>
                <p className="muted">A small shelf price isn’t always a small final bill.</p>
                <div className="reality-fact">
                  <span>01</span>
                  <div>
                    <h3>Delivery changes the picture</h3>
                    <p>Compare the payable total, including delivery once for every shop you use.</p>
                  </div>
                </div>
                <div className="reality-fact">
                  <span>02</span>
                  <div>
                    <h3>Offers come with conditions</h3>
                    <p>Instant offers require specific payment modes and store item subtotals before delivery.</p>
                  </div>
                </div>
                <div className="reality-fact">
                  <span>03</span>
                  <div>
                    <h3>Extra packs mean extra spend</h3>
                    <p>Whole packs may leave surplus. The receipt shows what you need and what you buy.</p>
                  </div>
                </div>
                <div className="info-box">
                  <strong>Cashback is for later</strong>
                  <p>Cashback never reduces the amount payable today.</p>
                </div>
                <LiveDataBadge location="Bengaluru Central" />
                {warnings.length > 0 && (
                  <details className="engine-warnings" open>
                    <summary>Calculation warnings</summary>
                    <ul>
                      {warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </details>
                )}
                </section>
              </Tilt>
            </div>
          </>
          );
        })()}
      </div>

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

    </main>
  );
}
