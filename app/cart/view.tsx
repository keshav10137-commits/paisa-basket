"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { demoCatalog } from "@/lib/demo-data";
import type { CartValidationSummary } from "@/lib/cart/types";
import type { PaymentMethod } from "@/lib/types";
import { money, PaymentControls } from "../components/ui";
import { AnimatedMoney, GlowEffect, Magnetic, Spotlight, Tilt } from "../components/motion-primitives";
import { getProductImageDataUri } from "@/lib/cart/product-media";
import { trackGroceryEvent } from "@/lib/analytics/client";
import {
  bandCartValue,
  bandDiscountAmount,
  GROCERY_EVENTS,
} from "@/lib/analytics/events";

interface ShopOption {
  id: string;
  name: string;
  deliveryFeePaise: number;
}

function formatPack(qty: number, unit: string) {
  if (unit === "g" && qty >= 1000) return `${qty / 1000} kg`;
  if (unit === "ml" && qty >= 1000) return `${qty / 1000} L`;
  return `${qty} ${unit}`;
}

export default function CartView({
  initialCart,
  shops,
  userEmail,
}: {
  initialCart: CartValidationSummary;
  shops: ShopOption[];
  userEmail: string;
}) {
  const tCart = useTranslations("cart");
  const [cart, setCart] = useState<CartValidationSummary>(initialCart);
  const [selectedShopId, setSelectedShopId] = useState<string>(initialCart.retailerId ?? "shop-b");
  const [searchQuery, setSearchQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflictOffer, setConflictOffer] = useState<{
    offerId: string;
    quantity: number;
    requestedRetailerName: string;
  } | null>(null);

  const activeRetailerId = cart.retailerId ?? selectedShopId;

  const catalogOffers = useMemo(() => {
    const prodMap = new Map(demoCatalog.products.map((p) => [p.id, p]));
    const q = searchQuery.trim().toLowerCase();
    return demoCatalog.offers
      .filter((o) => o.shopId === activeRetailerId && o.available)
      .map((o) => ({
        offer: o,
        product: prodMap.get(o.productId),
      }))
      .filter((entry): entry is { offer: (typeof demoCatalog.offers)[number]; product: NonNullable<typeof entry.product> } => {
        if (!entry.product) return false;
        if (!q) return true;
        return (
          entry.product.name.toLowerCase().includes(q) ||
          (entry.product.category ?? "").toLowerCase().includes(q)
        );
      })
      .slice(0, 18);
  }, [activeRetailerId, searchQuery]);

  async function addItem(offerId: string, quantity = 1, replaceCart = false) {
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    setConflictOffer(null);
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offerId,
          quantity,
          replaceCart,
          paymentMethod: cart.paymentMethod,
          upiOfferEligible: cart.upiOfferEligible,
        }),
      });
      const body = (await res.json()) as {
        cart?: CartValidationSummary;
        error?: { code?: string; message?: string; details?: { requestedRetailerName?: string } };
      };
      if (res.status === 409 && body.error?.code === "SINGLE_RETAILER_CONFLICT") {
        setConflictOffer({
          offerId,
          quantity,
          requestedRetailerName: body.error.details?.requestedRetailerName ?? "the selected store",
        });
        setErrorMsg(body.error.message ?? "Single-retailer ordering only.");
        return;
      }
      if (!res.ok || !body.cart) {
        throw new Error(body.error?.message ?? "Could not add item to cart.");
      }
      setCart(body.cart);
      setNotice("Cart updated with latest store pricing.");
      trackGroceryEvent(GROCERY_EVENTS.ADD_TO_CART, {
        retailer_id: body.cart.retailerId ?? activeRetailerId,
        product_count: body.cart.totalUnits,
        cart_value_band: bandCartValue(body.cart.finalTotalPaise),
        discount_amount_band: bandDiscountAmount(body.cart.discountPaise),
        replace_cart: replaceCart,
        page_name: "/cart",
        feature_name: "grocery_cart",
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not add item.");
    } finally {
      setBusy(false);
    }
  }

  async function updateQty(offerId: string, nextQty: number) {
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch("/api/cart", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offerId,
          quantity: Math.max(0, nextQty),
          paymentMethod: cart.paymentMethod,
          upiOfferEligible: cart.upiOfferEligible,
        }),
      });
      const body = (await res.json()) as { cart?: CartValidationSummary; error?: { message?: string } };
      if (!res.ok || !body.cart) throw new Error(body.error?.message ?? "Could not update quantity.");
      setCart(body.cart);
      if (nextQty <= 0) {
        trackGroceryEvent(GROCERY_EVENTS.REMOVE_FROM_CART, {
          retailer_id: body.cart.retailerId ?? activeRetailerId,
          product_count: body.cart.totalUnits,
          cart_value_band: bandCartValue(body.cart.finalTotalPaise),
          page_name: "/cart",
          feature_name: "grocery_cart",
        });
      } else {
        trackGroceryEvent(GROCERY_EVENTS.CART_UPDATED, {
          retailer_id: body.cart.retailerId ?? activeRetailerId,
          product_count: body.cart.totalUnits,
          cart_value_band: bandCartValue(body.cart.finalTotalPaise),
          discount_amount_band: bandDiscountAmount(body.cart.discountPaise),
          action: "quantity_changed",
          page_name: "/cart",
          feature_name: "grocery_cart",
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not update quantity.");
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(offerId: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/cart?offerId=${encodeURIComponent(offerId)}&payment=${cart.paymentMethod}&eligible=${cart.upiOfferEligible ? "on" : "off"}`,
        { method: "DELETE" },
      );
      const body = (await res.json()) as { cart?: CartValidationSummary; error?: { message?: string } };
      if (!res.ok || !body.cart) throw new Error(body.error?.message ?? "Could not remove item.");
      setCart(body.cart);
      trackGroceryEvent(GROCERY_EVENTS.REMOVE_FROM_CART, {
        retailer_id: body.cart.retailerId ?? activeRetailerId,
        product_count: body.cart.totalUnits,
        cart_value_band: bandCartValue(body.cart.finalTotalPaise),
        page_name: "/cart",
        feature_name: "grocery_cart",
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not remove item.");
    } finally {
      setBusy(false);
    }
  }

  async function clearCart() {
    setBusy(true);
    setErrorMsg(null);
    setConflictOffer(null);
    try {
      const res = await fetch("/api/cart", { method: "DELETE" });
      const body = (await res.json()) as { cart?: CartValidationSummary; error?: { message?: string } };
      if (!res.ok || !body.cart) throw new Error(body.error?.message ?? "Could not clear cart.");
      setCart(body.cart);
      setNotice("Cart cleared.");
      trackGroceryEvent(GROCERY_EVENTS.CART_UPDATED, {
        retailer_id: activeRetailerId,
        product_count: 0,
        cart_value_band: "0",
        discount_amount_band: "0",
        action: "cleared",
        page_name: "/cart",
        feature_name: "grocery_cart",
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not clear cart.");
    } finally {
      setBusy(false);
    }
  }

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
      if (!res.ok || !body.cart) throw new Error(body.error?.message ?? "Could not validate cart.");
      setCart(body.cart);
      trackGroceryEvent(GROCERY_EVENTS.CART_UPDATED, {
        retailer_id: body.cart.retailerId ?? activeRetailerId,
        product_count: body.cart.totalUnits,
        cart_value_band: bandCartValue(body.cart.finalTotalPaise),
        discount_amount_band: bandDiscountAmount(body.cart.discountPaise),
        action: "payment_changed",
        page_name: "/cart",
        feature_name: "grocery_cart",
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not revalidate cart.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="page-shell phase6-shell">
      <div className="section-heading">
        <div>
          <Link className="back-link" href="/compare">← Back to basket comparison</Link>
          <p className="eyebrow">Single-retailer Grocery Cart</p>
          <h1>Your Grocery Cart</h1>
          <p className="muted">
            Signed in as <strong>{userEmail}</strong>. Prices, stock, discounts, and minimum order rules are verified on the server.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <Link className="secondary-button" href="/orders">View Order History →</Link>
        </div>
      </div>

      {errorMsg && (
        <div className="panel form-error" role="alert">
          <p style={{ margin: 0 }}>{errorMsg}</p>
          {conflictOffer && (
            <div style={{ marginTop: "10px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => addItem(conflictOffer.offerId, conflictOffer.quantity, true)}
              >
                Replace cart with {conflictOffer.requestedRetailerName}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setConflictOffer(null);
                  setErrorMsg(null);
                }}
              >
                Keep current cart
              </button>
            </div>
          )}
        </div>
      )}

      {notice && (
        <p role="status" className="info-box" style={{ margin: 0 }}>
          {notice}
        </p>
      )}

      {cart.warnings.length > 0 && (
        <div className="info-box" role="status">
          <strong>Cart checks</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
            {cart.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="phase6-grid">
        <div style={{ display: "grid", gap: "20px" }}>
          <section className="panel mp-spotlight-parent" aria-label="Cart items">
            <Spotlight size={240} color="rgba(16, 185, 129, 0.1)" />
            <div className="section-heading" style={{ marginBottom: "14px" }}>
              <div>
                <h2 style={{ margin: 0 }}>
                  {cart.retailerName ? `Store: ${cart.retailerName}` : tCart("emptyTitle")}
                </h2>
                <p className="small-note" style={{ margin: "4px 0 0" }}>
                  {cart.retailerId
                    ? `${tCart("singleRetailerNotice")} (${cart.itemCount} · ${cart.totalUnits})`
                    : tCart("emptySubtitle")}
                </p>
              </div>
              {cart.items.length > 0 && (
                <button type="button" className="text-button" disabled={busy} onClick={clearCart}>
                  {tCart("clearCart")}
                </button>
              )}
            </div>

            {cart.items.length === 0 ? (
              <div className="empty-state">
                <p>No items in your cart yet. Add groceries from the store catalog below or from the comparison page.</p>
                <Link className="primary-button" href="/compare">Compare baskets first →</Link>
              </div>
            ) : (
              <div className="phase6-cart-list">
                {cart.items.map((item) => (
                  <article
                    key={item.offerId}
                    className={`phase6-cart-card ${!item.available ? "unavailable" : ""}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.imageUrl}
                      alt={item.productName}
                      className="phase6-thumb"
                      width={76}
                      height={76}
                    />
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <strong>{item.productName}</strong>
                        <span
                          className={`phase6-stock-pill ${
                            item.available ? (item.priceChanged ? "warn" : "ok") : "bad"
                          }`}
                        >
                          {item.available
                            ? item.priceChanged
                              ? "Price updated"
                              : "In stock"
                            : item.availabilityStatus === "expired"
                              ? "Expired"
                              : "Out of stock"}
                        </span>
                      </div>
                      <p className="small-note" style={{ margin: "4px 0" }}>
                        Pack: {formatPack(item.packageQuantity, item.unit)} · {money(item.currentUnitPricePaise)} / pack
                      </p>
                      {item.priceChanged && (
                        <p className="small-note" style={{ color: "#92400e", margin: "2px 0" }}>
                          Was {money(item.savedUnitPricePaise)}, updated to {money(item.currentUnitPricePaise)}.
                        </p>
                      )}
                      {item.issue && (
                        <p className="form-error" style={{ margin: "4px 0 0", fontSize: "12px" }}>
                          {item.issue}
                        </p>
                      )}
                    </div>

                    <div style={{ display: "grid", gap: "8px", justifyItems: "end" }}>
                      <strong>{item.available ? money(item.lineTotalPaise) : "Excluded"}</strong>
                      <div className="zepto-qty-stepper" role="group" aria-label={`Quantity for ${item.productName}`}>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Decrease ${item.productName}`}
                          onClick={() => updateQty(item.offerId, item.quantity - 1)}
                        >
                          −
                        </button>
                        <span>{item.quantity}</span>
                        <button
                          type="button"
                          disabled={busy || !item.available || item.quantity >= 50}
                          aria-label={`Increase ${item.productName}`}
                          onClick={() => updateQty(item.offerId, item.quantity + 1)}
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        className="text-button"
                        style={{ minHeight: "28px", padding: "2px 4px", fontSize: "12px" }}
                        disabled={busy}
                        onClick={() => removeItem(item.offerId)}
                      >
                        Remove
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="panel" aria-label="Add products from store">
            <div className="section-heading" style={{ marginBottom: "12px" }}>
              <div>
                <h2 style={{ margin: 0 }}>Add products</h2>
                <p className="small-note" style={{ margin: "4px 0 0" }}>
                  {cart.retailerId
                    ? `Showing available items at ${cart.retailerName}.`
                    : "Select a store to browse its products."}
                </p>
              </div>
              {!cart.retailerId && (
                <select
                  aria-label="Select retailer"
                  value={selectedShopId}
                  onChange={(e) => {
                    const nextShop = e.target.value;
                    setSelectedShopId(nextShop);
                    trackGroceryEvent(GROCERY_EVENTS.RETAILER_SELECTED, {
                      retailer_id: nextShop,
                      selection_source: "cart",
                      page_name: "/cart",
                      feature_name: "grocery_cart",
                    });
                  }}
                  style={{ minHeight: "40px", padding: "8px 10px", borderRadius: "10px", border: "1px solid var(--line)" }}
                >
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.deliveryFeePaise === 0 ? "Free delivery" : `${money(s.deliveryFeePaise)} delivery`})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="catalog-search-box" style={{ marginBottom: "12px" }}>
              <span aria-hidden="true">🔍</span>
              <input
                type="search"
                placeholder="Search groceries at this store..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search store products"
              />
            </div>

            <div className="catalog-results">
              {catalogOffers.map(({ offer, product }) => (
                <div className="catalog-item-card" key={offer.id}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getProductImageDataUri(product.name, product.category)}
                      alt={product.name}
                      width={44}
                      height={44}
                      style={{ borderRadius: "10px", border: "1px solid var(--line)" }}
                    />
                    <div>
                      <strong style={{ fontSize: "14px" }}>{product.name}</strong>
                      <small style={{ display: "block", color: "var(--muted)" }}>
                        {formatPack(offer.packageQuantity, product.unit)} · {money(offer.pricePaise)}
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="add-item-btn"
                    disabled={busy}
                    onClick={() => addItem(offer.id, 1, false)}
                  >
                    + Add
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>

        <Tilt rotationFactor={3} style={{ position: "sticky", top: "96px" }}>
          <aside className="panel mp-spotlight-parent">
            <Spotlight size={240} color="rgba(16, 185, 129, 0.14)" />
            <GlowEffect mode="breathe" opacity={cart.canCheckout ? 0.2 : 0.06} blur="strong" duration={7} />
            <p className="eyebrow">Order summary</p>
            <h2 style={{ marginTop: "4px" }}>Price Breakdown</h2>

            <PaymentControls
              method={cart.paymentMethod}
              eligible={cart.upiOfferEligible}
              onMethod={(m) => revalidatePayment(m, cart.upiOfferEligible)}
              onEligible={(v) => revalidatePayment(cart.paymentMethod, v)}
              disabled={busy || cart.items.length === 0}
            />

            <div className="phase6-summary-rows">
              <div className="phase6-summary-row">
                <span>Subtotal</span>
                <strong>{money(cart.subtotalPaise)}</strong>
              </div>
              <div className="phase6-summary-row" style={{ color: "var(--savings)" }}>
                <span>Discounts {cart.discountDescription ? `(${cart.discountDescription})` : ""}</span>
                <strong>−{money(cart.discountPaise)}</strong>
              </div>
              <div className="phase6-summary-row">
                <span>Delivery Charges</span>
                <strong>{cart.deliveryFeePaise === 0 ? "Free" : money(cart.deliveryFeePaise)}</strong>
              </div>
              {cart.minimumOrderPaise > 0 && (
                <div className="phase6-summary-row">
                  <span>Minimum Order</span>
                  <strong>
                    {cart.minimumOrderMet
                      ? `Met (${money(cart.minimumOrderPaise)})`
                      : `Add ${money(cart.minimumOrderShortfallPaise)} more`}
                  </strong>
                </div>
              )}
            </div>

            <div className="phase6-summary-total">
              <span>Final Payable</span>
              <AnimatedMoney paise={cart.finalTotalPaise} />
            </div>

            <Magnetic style={{ width: "100%" }} disabled={!cart.canCheckout || busy}>
              {cart.canCheckout ? (
                <Link
                  href={`/checkout?payment=${cart.paymentMethod}&eligible=${cart.upiOfferEligible ? "on" : "off"}`}
                  className="primary-button"
                  style={{ width: "100%", textAlign: "center" }}
                >
                  Proceed to Checkout →
                </Link>
              ) : (
                <button type="button" className="primary-button" style={{ width: "100%" }} disabled>
                  {cart.items.length === 0
                    ? "Add items to checkout"
                    : cart.hasUnavailableItems
                      ? "Remove unavailable items"
                      : `Minimum ${money(cart.minimumOrderPaise)} required`}
                </button>
              )}
            </Magnetic>
          </aside>
        </Tilt>
      </div>
    </main>
  );
}
