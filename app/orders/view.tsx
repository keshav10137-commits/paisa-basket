"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { GroceryOrderRecord } from "@/lib/orders/types";
import { money } from "../components/ui";
import { Spotlight, Tilt } from "../components/motion-primitives";

function pillClass(status: string): string {
  if (status === "delivered" || status === "confirmed" || status === "sent") return "ok";
  if (status === "cancelled" || status === "failed") return "bad";
  return "warn";
}

export default function OrdersView({
  initialOrders,
  userEmail,
}: {
  initialOrders: GroceryOrderRecord[];
  userEmail: string;
}) {
  const tOrders = useTranslations("orders");
  const tCart = useTranslations("cart");
  return (
    <main id="main-content" className="page-shell phase6-shell">
      <div className="section-heading">
        <div>
          <Link className="back-link" href="/cart">← Back to cart</Link>
          <p className="eyebrow">{tOrders("subtitle")}</p>
          <h1>{tOrders("title")}</h1>
          <p className="muted">Signed in as <strong>{userEmail}</strong>.</p>
        </div>
        <Link className="primary-button" href="/cart">{tCart("title")} →</Link>
      </div>

      {initialOrders.length === 0 ? (
        <div className="panel empty-state">
          <h2>{tOrders("empty")}</h2>
          <p>Add items to your cart and complete checkout to track your orders here.</p>
          <Link className="primary-button" href="/compare">Compare a Basket →</Link>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "16px" }}>
          {initialOrders.map((order) => {
            const latestEmail = order.emailDeliveries?.[0] ?? null;
            return (
              <Tilt key={order.id} rotationFactor={2.5}>
                <article className="phase6-order-card mp-spotlight-parent">
                  <Spotlight size={220} color="rgba(16, 185, 129, 0.1)" />
                  <div className="section-heading" style={{ marginBottom: 0 }}>
                    <div>
                      <p className="eyebrow" style={{ margin: 0 }}>{order.orderNumber}</p>
                      <h2 style={{ margin: "4px 0" }}>{order.retailerName}</h2>
                      <p className="small-note" style={{ margin: 0 }}>
                        {new Date(order.createdAt).toLocaleString("en-IN")} · {order.items.length} item(s)
                      </p>
                    </div>
                    <div style={{ display: "grid", gap: "6px", justifyItems: "end" }}>
                      <strong style={{ fontSize: "20px" }}>{money(order.totalPaise)}</strong>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        <span className={`phase6-stock-pill ${pillClass(order.status)}`}>
                          {order.status.replaceAll("_", " ")}
                        </span>
                        <span className={`phase6-stock-pill ${pillClass(latestEmail?.status ?? "pending")}`}>
                          Email: {latestEmail?.status ?? "pending"}
                        </span>
                      </div>
                    </div>
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: "13px" }}>
                    {order.items.map((i) => `${i.productName} × ${i.quantity}`).join(" · ")}
                  </p>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <span className="small-note" style={{ margin: 0 }}>
                      {order.deliveryAddress.line1}, {order.deliveryAddress.city} - {order.deliveryAddress.pincode}
                    </span>
                    <Link className="secondary-button" href={`/orders/${order.id}`}>
                      View Details &amp; Tracking →
                    </Link>
                  </div>
                </article>
              </Tilt>
            );
          })}
        </div>
      )}
    </main>
  );
}
