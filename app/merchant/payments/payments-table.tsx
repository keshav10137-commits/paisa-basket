"use client";

import { useState } from "react";
import type { CustomerPaymentRecord } from "@/lib/payment/types";
import { formatMoney } from "@/lib/receipt-utils";

export default function MerchantPaymentsTable({
  initialPayments,
}: {
  initialPayments: CustomerPaymentRecord[];
}) {
  const [payments, setPayments] = useState<CustomerPaymentRecord[]>(initialPayments);
  const [filter, setFilter] = useState<"all" | "pending" | "verified">("all");
  const [search, setSearch] = useState("");
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const filtered = payments.filter((p) => {
    if (filter !== "all" && p.status !== filter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchOrder = p.orderId.toLowerCase().includes(q);
      const matchUtr = (p.transactionRef ?? "").toLowerCase().includes(q);
      const matchPayer = (p.payerIdentifier ?? "").toLowerCase().includes(q);
      const matchName = (p.customerName ?? "").toLowerCase().includes(q);
      return matchOrder || matchUtr || matchPayer || matchName;
    }
    return true;
  });

  const totalRevenuePaise = payments
    .filter((p) => p.status === "verified")
    .reduce((sum, p) => sum + p.amountPaise, 0);

  const pendingCount = payments.filter((p) => p.status === "pending").length;
  const verifiedCount = payments.filter((p) => p.status === "verified").length;

  const handleVerify = async (orderId: string, action: "verify" | "reject") => {
    setBusyOrderId(orderId);
    setMessage(null);

    try {
      const res = await fetch("/api/merchant/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, action }),
      });

      const data = await res.json();
      if (!res.ok) {
        const errorText = typeof data.error === "string" ? data.error : data.error?.message;
        throw new Error(errorText ?? "Action failed");
      }

      setPayments((prev) =>
        prev.map((p) => (p.orderId === orderId ? { ...p, status: action === "verify" ? "verified" : "failed" } : p))
      );
      setMessage(`Order ${orderId} marked as ${action === "verify" ? "merchant-reviewed" : "rejected"}. Bank settlement is not independently verified.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Verification error");
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div>
      {/* Metric Cards Row */}
      <div className="merchant-metrics-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px", margin: "16px 0 24px" }}>
        <div className="panel" style={{ padding: "20px" }}>
          <p className="eyebrow" style={{ margin: "0 0 4px" }}>Merchant-reviewed amount</p>
          <div style={{ fontSize: "28px", fontWeight: 800, color: "var(--savings)" }}>
            {formatMoney(totalRevenuePaise)}
          </div>
          <small className="muted">{verifiedCount} merchant-reviewed records</small>
        </div>
        <div className="panel" style={{ padding: "20px" }}>
          <p className="eyebrow" style={{ margin: "0 0 4px" }}>Pending Verification</p>
          <div style={{ fontSize: "28px", fontWeight: 800, color: pendingCount > 0 ? "#b45309" : "var(--ink)" }}>
            {pendingCount}
          </div>
          <small className="muted">Customer UTR / Paytm submissions awaiting review</small>
        </div>
        <div className="panel" style={{ padding: "20px" }}>
          <p className="eyebrow" style={{ margin: "0 0 4px" }}>Payment channel status</p>
          <div style={{ fontSize: "16px", fontWeight: 700, fontFamily: "monospace", color: "#1d4ed8", margin: "6px 0" }}>
            Not connected
          </div>
          <small className="muted">Merchant payee binding is unavailable. Online payments are paused.</small>
        </div>
      </div>

      {message && (
        <div className="info-box" style={{ margin: "0 0 16px" }} role="status">
          <strong>Notice:</strong> {message}
        </div>
      )}

      {/* Filter and Search Bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", flexWrap: "wrap", margin: "16px 0" }}>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            className={`payment-tab ${filter === "all" ? "active" : ""}`}
            style={{ padding: "8px 16px", borderRadius: "10px", fontSize: "13px" }}
            onClick={() => setFilter("all")}
          >
            All ({payments.length})
          </button>
          <button
            type="button"
            className={`payment-tab ${filter === "pending" ? "active" : ""}`}
            style={{ padding: "8px 16px", borderRadius: "10px", fontSize: "13px" }}
            onClick={() => setFilter("pending")}
          >
            ⏳ Pending ({pendingCount})
          </button>
          <button
            type="button"
            className={`payment-tab ${filter === "verified" ? "active" : ""}`}
            style={{ padding: "8px 16px", borderRadius: "10px", fontSize: "13px" }}
            onClick={() => setFilter("verified")}
          >
            ✓ Merchant-reviewed ({verifiedCount})
          </button>
        </div>

        <input
          type="search"
          placeholder="Search by Order ID, UTR, Paytm Ref or Customer name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="payment-text-input"
          style={{ maxWidth: "360px" }}
        />
      </div>

      {/* Payments Table */}
      {filtered.length === 0 ? (
        <div className="empty-state" style={{ padding: "32px", textAlign: "center" }}>
          <strong>No payment transactions found</strong>
          <p>Customer payments and Paytm orders will appear here for verification once submitted.</p>
        </div>
      ) : (
        <div style={{ overflowX: "auto", background: "white", borderRadius: "16px", border: "1px solid var(--line)" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px", textAlign: "left" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--line)", background: "var(--canvas)" }}>
                <th style={{ padding: "12px 16px" }}>Order ID</th>
                <th style={{ padding: "12px 16px" }}>Store</th>
                <th style={{ padding: "12px 16px" }}>Amount</th>
                <th style={{ padding: "12px 16px" }}>Method</th>
                <th style={{ padding: "12px 16px" }}>Customer &amp; Phone (Private)</th>
                <th style={{ padding: "12px 16px" }}>Transaction Ref / UTR (Private)</th>
                <th style={{ padding: "12px 16px" }}>Status</th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id} style={{ borderBottom: "1px solid var(--line)" }}>
                  <td style={{ padding: "12px 16px", fontWeight: 700 }}>
                    <code>{p.orderId}</code>
                  </td>
                  <td style={{ padding: "12px 16px" }}>{p.shopName}</td>
                  <td style={{ padding: "12px 16px", fontWeight: 700 }}>
                    {formatMoney(p.amountPaise)}
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    <span style={{ textTransform: "uppercase", fontSize: "11px", fontWeight: 700, padding: "3px 8px", borderRadius: "6px", background: "var(--blue-soft)", color: "var(--blue)" }}>
                      {p.paymentMethod}
                    </span>
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    <strong>{p.customerName || "Customer"}</strong>
                    {p.customerPhone && <small style={{ display: "block", color: "var(--muted)" }}>📞 {p.customerPhone}</small>}
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    {p.transactionRef ? (
                      <code style={{ background: "#fef3c7", padding: "2px 6px", borderRadius: "4px", color: "#92400e" }}>
                        {p.transactionRef}
                      </code>
                    ) : (
                      <span className="muted">Awaiting UTR</span>
                    )}
                    {p.payerIdentifier && <small style={{ display: "block", color: "var(--muted)" }}>ID: {p.payerIdentifier}</small>}
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "4px 8px",
                        borderRadius: "6px",
                        fontSize: "12px",
                        fontWeight: 700,
                        background: p.status === "verified" ? "#dcfce7" : p.status === "pending" ? "#fef3c7" : "#fee2e2",
                        color: p.status === "verified" ? "#166534" : p.status === "pending" ? "#92400e" : "#991b1b",
                      }}
                    >
                      {p.status === "verified" ? "✓ Merchant-reviewed" : p.status === "pending" ? "⏳ Pending" : "✕ Rejected"}
                    </span>
                  </td>
                  <td style={{ padding: "12px 16px", textAlign: "right" }}>
                    {p.status === "pending" ? (
                      <div style={{ display: "inline-flex", gap: "6px" }}>
                        <button
                          type="button"
                          className="primary-button"
                          style={{ minHeight: "32px", padding: "6px 12px", fontSize: "12px" }}
                          disabled={busyOrderId === p.orderId}
                          onClick={() => handleVerify(p.orderId, "verify")}
                        >
                          ✓ Approve
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          style={{ minHeight: "32px", padding: "6px 10px", fontSize: "12px", color: "#b91c1c" }}
                          disabled={busyOrderId === p.orderId}
                          onClick={() => handleVerify(p.orderId, "reject")}
                        >
                          ✕ Reject
                        </button>
                      </div>
                    ) : (
                      <span className="small-note" style={{ margin: 0 }}>Completed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
