"use client";

import Link from "next/link";
import { useState } from "react";
import type { GroceryOrderRecord } from "@/lib/orders/types";
import { money } from "../../components/ui";
import { Spotlight } from "../../components/motion-primitives";
import { getAnalyticsConsentHeader } from "@/lib/analytics/consent";

function pillClass(status: string): string {
  if (status === "delivered" || status === "confirmed" || status === "sent") return "ok";
  if (status === "cancelled" || status === "failed") return "bad";
  return "warn";
}

export default function OrderDetailView({ initialOrder }: { initialOrder: GroceryOrderRecord }) {
  const [order, setOrder] = useState<GroceryOrderRecord>(initialOrder);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  const canCancel = order.status === "pending_confirmation" || order.status === "confirmed";
  const canConfirmPayment = order.paymentStatus === "pending" && order.status !== "cancelled";

  async function runAction(url: string, method: string, body?: unknown, successMsg?: string) {
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...getAnalyticsConsentHeader(),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json()) as {
        order?: GroceryOrderRecord;
        emailDeliveries?: GroceryOrderRecord["emailDeliveries"];
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? "Request failed.");
      if (json.order) setOrder(json.order);
      else if (json.emailDeliveries) {
        setOrder((prev) => ({ ...prev, emailDeliveries: json.emailDeliveries }));
      }
      if (successMsg) setNotice(successMsg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="page-shell phase6-shell">
      <div className="section-heading">
        <div>
          <Link className="back-link" href="/orders">← Back to order history</Link>
          <p className="eyebrow">{order.orderNumber}</p>
          <h1>{order.retailerName}</h1>
          <p className="muted">
            Placed on {new Date(order.createdAt).toLocaleString("en-IN")} · Confirmed by customer
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <span className={`phase6-stock-pill ${pillClass(order.status)}`}>
            Status: {order.status.replaceAll("_", " ")}
          </span>
          <span className={`phase6-stock-pill ${pillClass(order.paymentStatus)}`}>
            Payment: {order.paymentStatus.replaceAll("_", " ")}
          </span>
        </div>
      </div>

      {errorMsg && <p className="panel form-error" role="alert" style={{ margin: 0 }}>{errorMsg}</p>}
      {notice && <p className="info-box" role="status" style={{ margin: 0 }}>{notice}</p>}

      <div className="phase6-grid">
        <div style={{ display: "grid", gap: "20px" }}>
          <section className="panel mp-spotlight-parent">
            <Spotlight size={240} color="rgba(16, 185, 129, 0.1)" />
            <h2 style={{ marginTop: 0 }}>Items Ordered</h2>
            <div className="phase6-cart-list">
              {order.items.map((item) => (
                <div className="phase6-cart-card" key={item.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.imageUrl || "/icon.svg"}
                    alt={item.productName}
                    className="phase6-thumb"
                    width={64}
                    height={64}
                  />
                  <div>
                    <strong>{item.productName}</strong>
                    <p className="small-note" style={{ margin: "4px 0 0" }}>
                      {item.packageQuantity} {item.unit} × {item.quantity} · {money(item.unitPricePaise)} / pack
                    </p>
                  </div>
                  <strong>{money(item.lineTotalPaise)}</strong>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <h2 style={{ marginTop: 0 }}>Status Timeline</h2>
            <ul className="phase6-timeline">
              {(order.statusHistory ?? []).map((entry) => (
                <li key={entry.id}>
                  <div>
                    <strong>{entry.status.replaceAll("_", " ")}</strong>
                    {entry.note && <div className="small-note" style={{ margin: "2px 0 0" }}>{entry.note}</div>}
                  </div>
                  <span className="small-note" style={{ margin: 0 }}>
                    {new Date(entry.recordedAt).toLocaleString("en-IN")}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel">
            <div className="section-heading" style={{ marginBottom: "8px" }}>
              <h2 style={{ margin: 0 }}>Email Notifications (Resend Outbox)</h2>
              {(order.emailDeliveries ?? []).some((e) => e.status !== "sent" && e.attempts < e.maxAttempts) && (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => runAction(`/api/orders/${order.id}/emails/retry`, "POST", undefined, "Email retry processed.")}
                >
                  Retry Pending/Failed Emails
                </button>
              )}
            </div>
            <ul className="phase6-timeline">
              {(order.emailDeliveries ?? []).map((email) => (
                <li key={email.id}>
                  <div>
                    <strong>{email.emailType.replaceAll("_", " ")}</strong> · {email.recipientEmail}
                    <div className="small-note" style={{ margin: "2px 0 0" }}>
                      Attempts: {email.attempts}/{email.maxAttempts}
                      {email.providerMessageId ? ` · Resend ID: ${email.providerMessageId}` : ""}
                      {email.lastError ? ` · Error: ${email.lastError}` : ""}
                    </div>
                  </div>
                  <span className={`phase6-stock-pill ${pillClass(email.status)}`}>
                    {email.status}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside style={{ display: "grid", gap: "20px" }}>
          <section className="panel">
            <h2 style={{ marginTop: 0 }}>Payment &amp; Totals</h2>
            <div className="phase6-summary-rows">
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
            </div>
            <div className="phase6-summary-total">
              <span>Final Total</span>
              <strong>{money(order.totalPaise)}</strong>
            </div>

            <div className="small-note" style={{ marginBottom: "12px" }}>
              <strong>Delivery Address:</strong><br />
              {order.customerName} ({order.customerPhone})<br />
              {order.deliveryAddress.line1}{order.deliveryAddress.line2 ? `, ${order.deliveryAddress.line2}` : ""}<br />
              {order.deliveryAddress.city} - {order.deliveryAddress.pincode}
            </div>

            {canConfirmPayment && (
              <div style={{ display: "grid", gap: "8px", marginTop: "14px", paddingTop: "14px", borderTop: "1px solid var(--line)" }}>
                <label htmlFor="confirm-pay-ref" style={{ fontSize: "13px", fontWeight: 700 }}>
                  Confirm Payment Reference
                </label>
                <input
                  id="confirm-pay-ref"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="UTR / Transaction Reference"
                  style={{ minHeight: "40px", padding: "8px 10px", borderRadius: "10px", border: "1px solid var(--line)" }}
                />
                <button
                  type="button"
                  className="primary-button"
                  disabled={busy || paymentRef.trim().length < 4}
                  onClick={() =>
                    runAction(
                      `/api/orders/${order.id}/payment`,
                      "POST",
                      { paymentReference: paymentRef },
                      "Payment confirmed and receipt email queued.",
                    )
                  }
                >
                  Confirm Payment
                </button>
              </div>
            )}

            {canCancel && (
              <div style={{ display: "grid", gap: "8px", marginTop: "14px", paddingTop: "14px", borderTop: "1px solid var(--line)" }}>
                <input
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Cancellation reason (optional)"
                  style={{ minHeight: "40px", padding: "8px 10px", borderRadius: "10px", border: "1px solid var(--line)" }}
                />
                <button
                  type="button"
                  className="secondary-button"
                  style={{ borderColor: "#fca5a5", color: "#991b1b" }}
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      `/api/orders/${order.id}/cancel`,
                      "POST",
                      { reason: cancelReason || "Cancelled by customer" },
                      "Order cancelled and cancellation email sent.",
                    )
                  }
                >
                  Cancel Order
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
