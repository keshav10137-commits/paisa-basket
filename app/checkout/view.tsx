"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CartValidationSummary } from "@/lib/cart/types";
import type { EmailOutboxRecord, GroceryOrderRecord } from "@/lib/orders/types";
import type { PaymentMethod } from "@/lib/types";
import { money, PaymentControls } from "../components/ui";
import { AnimatedMoney, GlowEffect, Magnetic, Spotlight, Tilt } from "../components/motion-primitives";
import { trackGroceryEvent } from "@/lib/analytics/client";
import { getAnalyticsConsentHeader } from "@/lib/analytics/consent";
import {
  bandCartValue,
  bandDiscountAmount,
  GROCERY_EVENTS,
} from "@/lib/analytics/events";

function formatPack(qty: number, unit: string) {
  if (unit === "g" && qty >= 1000) return `${qty / 1000} kg`;
  if (unit === "ml" && qty >= 1000) return `${qty / 1000} L`;
  return `${qty} ${unit}`;
}

export default function CheckoutView({
  initialCart,
  defaultEmail,
}: {
  initialCart: CartValidationSummary;
  defaultEmail: string;
}) {
  const [cart, setCart] = useState<CartValidationSummary>(initialCart);
  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? `pb_${crypto.randomUUID()}`
      : `pb_${Date.now()}_${Math.random().toString(36).slice(2)}`,
  );

  // Customer & delivery address state
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState(defaultEmail);
  const [customerPhone, setCustomerPhone] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [pincode, setPincode] = useState("560001");
  const [landmark, setLandmark] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<{
    order: GroceryOrderRecord;
    emailDelivery: EmailOutboxRecord | null;
  } | null>(null);
  const [retryingEmail, setRetryingEmail] = useState(false);
  const placedOrderRef = useRef(false);

  useEffect(() => {
    placedOrderRef.current = Boolean(placedOrder);
  }, [placedOrder]);

  useEffect(() => {
    if (!initialCart.retailerId || initialCart.items.length === 0) return;
    trackGroceryEvent(
      GROCERY_EVENTS.CHECKOUT_STARTED,
      {
        retailer_id: initialCart.retailerId,
        product_count: initialCart.totalUnits,
        cart_value_band: bandCartValue(initialCart.finalTotalPaise),
        discount_amount_band: bandDiscountAmount(initialCart.discountPaise),
        payment_method: initialCart.paymentMethod,
        page_name: "/checkout",
        feature_name: "grocery_checkout",
      },
      { dedupeKey: idempotencyKey },
    );

    const onBeforeUnload = () => {
      if (!placedOrderRef.current) {
        trackGroceryEvent(
          GROCERY_EVENTS.CHECKOUT_ABANDONED,
          {
            retailer_id: initialCart.retailerId ?? undefined,
            product_count: initialCart.totalUnits,
            cart_value_band: bandCartValue(initialCart.finalTotalPaise),
            payment_method: initialCart.paymentMethod,
            page_name: "/checkout",
            feature_name: "grocery_checkout",
          },
          { dedupeKey: `abandon:${idempotencyKey}` },
        );
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [idempotencyKey, initialCart]);

  async function revalidatePayment(method: PaymentMethod, eligible: boolean) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/cart/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: method, upiOfferEligible: eligible }),
      });
      const body = (await res.json()) as { cart?: CartValidationSummary; error?: { message?: string } };
      if (!res.ok || !body.cart) throw new Error(body.error?.message ?? "Failed to revalidate cart.");
      setCart(body.cart);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not update payment totals.");
    } finally {
      setBusy(false);
    }
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed) {
      setErrorMsg("Please check the explicit order confirmation box before placing your order.");
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAnalyticsConsentHeader(),
        },
        body: JSON.stringify({
          confirmed: true,
          idempotencyKey,
          paymentMethod: cart.paymentMethod,
          upiOfferEligible: cart.upiOfferEligible,
          customerName,
          customerEmail,
          customerPhone,
          deliveryAddress: {
            line1,
            line2: line2 || undefined,
            city,
            pincode,
            landmark: landmark || undefined,
          },
          notes: notes || undefined,
          paymentReference: paymentReference || undefined,
        }),
      });
      const body = (await res.json()) as {
        order?: GroceryOrderRecord;
        emailDelivery?: EmailOutboxRecord | null;
        error?: { message?: string };
      };
      if (!res.ok || !body.order) {
        throw new Error(body.error?.message ?? "Unable to place order.");
      }
      setPlacedOrder({ order: body.order, emailDelivery: body.emailDelivery ?? null });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setBusy(false);
    }
  }

  async function retryConfirmationEmail() {
    if (!placedOrder) return;
    setRetryingEmail(true);
    try {
      const res = await fetch(`/api/orders/${placedOrder.order.id}/emails/retry`, { method: "POST" });
      const body = (await res.json()) as { emailDeliveries?: EmailOutboxRecord[] };
      if (res.ok && body.emailDeliveries?.length) {
        setPlacedOrder((prev) =>
          prev ? { ...prev, emailDelivery: body.emailDeliveries![0] } : prev,
        );
      }
    } finally {
      setRetryingEmail(false);
    }
  }

  if (placedOrder) {
    const { order, emailDelivery } = placedOrder;
    return (
      <main id="main-content" className="page-shell phase6-shell">
        <div className="panel mp-spotlight-parent" style={{ maxWidth: "760px" }}>
          <Spotlight size={280} color="rgba(16, 185, 129, 0.16)" />
          <p className="eyebrow">Order confirmed</p>
          <h1>Thank you, {order.customerName}!</h1>
          <p className="muted">
            Order <strong>{order.orderNumber}</strong> has been placed with <strong>{order.retailerName}</strong>.
          </p>

          <div className="phase6-summary-rows">
            <div className="phase6-summary-row">
              <span>Order Status</span>
              <span className="phase6-stock-pill ok">{order.status.replaceAll("_", " ")}</span>
            </div>
            <div className="phase6-summary-row">
              <span>Payment</span>
              <strong>{order.paymentMethod.toUpperCase()} ({order.paymentStatus.replaceAll("_", " ")})</strong>
            </div>
            <div className="phase6-summary-row">
              <span>Subtotal</span>
              <strong>{money(order.subtotalPaise)}</strong>
            </div>
            <div className="phase6-summary-row" style={{ color: "var(--savings)" }}>
              <span>Discounts</span>
              <strong>−{money(order.discountPaise)}</strong>
            </div>
            <div className="phase6-summary-row">
              <span>Delivery Charges</span>
              <strong>{order.deliveryFeePaise === 0 ? "Free" : money(order.deliveryFeePaise)}</strong>
            </div>
            <div className="phase6-summary-row" style={{ fontSize: "17px", fontWeight: 800 }}>
              <span>Final Total</span>
              <strong>{money(order.totalPaise)}</strong>
            </div>
          </div>

          <div className="info-box" style={{ marginBottom: "18px" }}>
            <strong>Confirmation Email ({order.customerEmail})</strong>
            {emailDelivery?.status === "sent" ? (
              <p style={{ margin: "6px 0 0" }}>
                Delivered via Resend (ID: <code>{emailDelivery.providerMessageId}</code>).
              </p>
            ) : (
              <div style={{ marginTop: "6px" }}>
                <p style={{ margin: "0 0 8px" }}>
                  Email status: <strong>{emailDelivery?.status ?? "pending"}</strong>
                  {emailDelivery?.lastError ? ` · ${emailDelivery.lastError}` : ""}. Your order is safely saved.
                </p>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={retryingEmail}
                  onClick={retryConfirmationEmail}
                >
                  {retryingEmail ? "Retrying email…" : "Retry Confirmation Email"}
                </button>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
            <Link className="primary-button" href={`/orders/${order.id}`}>
              Track Order Details →
            </Link>
            <Link className="secondary-button" href="/orders">
              View All Orders
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (cart.items.length === 0) {
    return (
      <main id="main-content" className="page-shell phase6-shell">
        <Link className="back-link" href="/cart">← Back to cart</Link>
        <div className="panel">
          <h1>Your cart is empty</h1>
          <p className="muted">Add grocery items from a store before checking out.</p>
          <Link className="primary-button" href="/cart">Go to Cart →</Link>
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="page-shell phase6-shell">
      <div>
        <Link className="back-link" href="/cart">← Back to cart</Link>
        <p className="eyebrow">Verified Backend Checkout</p>
        <h1>Review &amp; Confirm Order</h1>
        <p className="muted">
          Ordering from <strong>{cart.retailerName}</strong>. All prices and totals are recalculated on the server.
        </p>
      </div>

      {errorMsg && (
        <p className="panel form-error" role="alert" style={{ margin: 0 }}>
          {errorMsg}
        </p>
      )}

      {!cart.canCheckout && (
        <div className="panel form-error" role="alert">
          <strong>Checkout blocked:</strong> {cart.warnings.join(" ")}{" "}
          <Link href="/cart" style={{ textDecoration: "underline", marginLeft: "6px" }}>
            Fix in Cart →
          </Link>
        </div>
      )}

      <form onSubmit={submitOrder} className="phase6-grid">
        <div style={{ display: "grid", gap: "20px" }}>
          <section className="panel">
            <h2 style={{ marginTop: 0 }}>1. Customer Details</h2>
            <div className="phase6-form-grid">
              <div className="phase6-field">
                <label htmlFor="checkout-name">Full Name</label>
                <input
                  id="checkout-name"
                  required
                  minLength={2}
                  maxLength={100}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Keshav G"
                />
              </div>
              <div className="phase6-field">
                <label htmlFor="checkout-phone">Mobile Number</label>
                <input
                  id="checkout-phone"
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                />
              </div>
              <div className="phase6-field full">
                <label htmlFor="checkout-email">Email for Order Updates &amp; Receipt</label>
                <input
                  id="checkout-email"
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="panel">
            <h2 style={{ marginTop: 0 }}>2. Delivery Address</h2>
            <div className="phase6-form-grid">
              <div className="phase6-field full">
                <label htmlFor="addr-line1">House / Flat &amp; Street Address</label>
                <input
                  id="addr-line1"
                  required
                  minLength={5}
                  maxLength={200}
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                  placeholder="Flat 402, Green Park Residency, MG Road"
                />
              </div>
              <div className="phase6-field">
                <label htmlFor="addr-line2">Apartment / Locality (Optional)</label>
                <input
                  id="addr-line2"
                  maxLength={200}
                  value={line2}
                  onChange={(e) => setLine2(e.target.value)}
                  placeholder="Ashok Nagar"
                />
              </div>
              <div className="phase6-field">
                <label htmlFor="addr-landmark">Landmark (Optional)</label>
                <input
                  id="addr-landmark"
                  maxLength={120}
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Near Trinity Metro"
                />
              </div>
              <div className="phase6-field">
                <label htmlFor="addr-city">City</label>
                <input
                  id="addr-city"
                  required
                  minLength={2}
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </div>
              <div className="phase6-field">
                <label htmlFor="addr-pincode">Pincode</label>
                <input
                  id="addr-pincode"
                  required
                  pattern="\d{6}"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="560001"
                />
              </div>
              <div className="phase6-field full">
                <label htmlFor="checkout-notes">Delivery Instructions (Optional)</label>
                <input
                  id="checkout-notes"
                  maxLength={240}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Leave at security gate / call on arrival"
                />
              </div>
            </div>
          </section>

          <section className="panel">
            <h2 style={{ marginTop: 0 }}>3. Payment &amp; Explicit Confirmation</h2>
            <PaymentControls
              method={cart.paymentMethod}
              eligible={cart.upiOfferEligible}
              onMethod={(m) => revalidatePayment(m, cart.upiOfferEligible)}
              onEligible={(v) => revalidatePayment(cart.paymentMethod, v)}
              disabled={busy}
            />
            {cart.paymentMethod !== "cash" && (
              <div className="phase6-field" style={{ marginTop: "12px" }}>
                <label htmlFor="payment-ref">UPI / Card Reference (Optional — can confirm after placing)</label>
                <input
                  id="payment-ref"
                  maxLength={120}
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="e.g. UTR 428901234567"
                />
              </div>
            )}

            <label
              style={{
                display: "flex",
                gap: "10px",
                alignItems: "flex-start",
                marginTop: "16px",
                padding: "14px",
                borderRadius: "12px",
                border: "1px solid var(--line)",
                background: "var(--canvas)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                required
                style={{ marginTop: "3px", width: "18px", height: "18px" }}
              />
              <span style={{ fontSize: "13px" }}>
                <strong>Explicit order confirmation:</strong> I have reviewed the retailer ({cart.retailerName}), items, delivery address, and final payable amount of{" "}
                <strong>{money(cart.finalTotalPaise)}</strong>, and confirm placing this order.
              </span>
            </label>
          </section>
        </div>

        <Tilt rotationFactor={3} style={{ position: "sticky", top: "96px" }}>
          <aside className="panel mp-spotlight-parent">
            <Spotlight size={240} color="rgba(16, 185, 129, 0.14)" />
            <GlowEffect mode="breathe" opacity={0.2} blur="strong" duration={7} />
            <p className="eyebrow">Retailer Summary</p>
            <h2 style={{ marginTop: "4px", marginBottom: "4px" }}>{cart.retailerName}</h2>
            {cart.shop?.locality && (
              <p className="small-note" style={{ marginTop: 0 }}>
                📍 {cart.shop.locality} {cart.shop.deliveryEtaMin ? `· ~${cart.shop.deliveryEtaMin} mins` : ""}
              </p>
            )}

            <div style={{ display: "grid", gap: "8px", marginTop: "12px" }}>
              {cart.items.map((item) => (
                <div
                  key={item.offerId}
                  style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", gap: "8px" }}
                >
                  <span>
                    {item.productName} ({formatPack(item.packageQuantity, item.unit)}) × {item.quantity}
                  </span>
                  <strong>{money(item.lineTotalPaise)}</strong>
                </div>
              ))}
            </div>

            <div className="phase6-summary-rows">
              <div className="phase6-summary-row">
                <span>Subtotal</span>
                <strong>{money(cart.subtotalPaise)}</strong>
              </div>
              <div className="phase6-summary-row" style={{ color: "var(--savings)" }}>
                <span>Discounts</span>
                <strong>−{money(cart.discountPaise)}</strong>
              </div>
              <div className="phase6-summary-row">
                <span>Delivery Charges</span>
                <strong>{cart.deliveryFeePaise === 0 ? "Free" : money(cart.deliveryFeePaise)}</strong>
              </div>
            </div>

            <div className="phase6-summary-total">
              <span>Final Payable</span>
              <AnimatedMoney paise={cart.finalTotalPaise} />
            </div>

            <Magnetic style={{ width: "100%" }} disabled={busy || !cart.canCheckout || !confirmed}>
              <button
                type="submit"
                className="primary-button"
                style={{ width: "100%" }}
                disabled={busy || !cart.canCheckout || !confirmed}
              >
                {busy ? "Placing Order…" : `Confirm & Place Order (${money(cart.finalTotalPaise)}) →`}
              </button>
            </Magnetic>
          </aside>
        </Tilt>
      </form>
    </main>
  );
}
