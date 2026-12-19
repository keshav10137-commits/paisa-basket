"use client";

import React, { useCallback, useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { money } from "@/app/components/ui";
import {
  AnimatedMoney,
  GlowEffect,
  Magnetic,
  Spotlight,
  Tilt,
} from "@/app/components/motion-primitives";
import type {
  NormalizedRetailerProduct,
  RetailerCart,
  RetailerConnectionSummary,
  RetailerOrder,
  RetailerPaymentMethod,
  RetailerProductComparison,
} from "@/lib/retailers/types";

interface StatusPayload extends RetailerConnectionSummary {
  migrationApplied: boolean;
  encryptionConfigured: boolean;
}

const CATEGORIES = [
  "All",
  "Atta, Flours & Grains",
  "Rice & Rice Products",
  "Dairy, Bread & Breakfast",
  "Cooking Oils & Ghee",
  "Snacks & Beverages",
  "Household Care",
];

function PriceStatusBadge({ status }: { status: NormalizedRetailerProduct["priceStatus"] }) {
  const labels: Record<NormalizedRetailerProduct["priceStatus"], string> = {
    live: "Live Zepto price",
    cached: "Cached / Sample",
    unavailable: "Unavailable",
    unverified: "Price unverified",
  };
  return <span className={`zepto-status-pill ${status}`}>{labels[status]}</span>;
}

export default function ZeptoView({
  userEmail,
  initialStatus,
  initialQuery = "",
  bannerSuccess = null,
  bannerError = null,
}: {
  userEmail: string;
  initialStatus: StatusPayload;
  initialQuery?: string;
  bannerSuccess?: string | null;
  bannerError?: string | null;
}) {
  const [status, setStatus] = useState<StatusPayload>(initialStatus);
  const [notice, setNotice] = useState<string | null>(bannerSuccess);
  const [errorMsg, setErrorMsg] = useState<string | null>(bannerError);
  const [connecting, setConnecting] = useState(false);

  // Search state
  const [query, setQuery] = useState(initialQuery || "Aashirvaad Atta 5 kg");
  const [category, setCategory] = useState("All");
  const [location, setLocation] = useState("Bengaluru Central");
  const [page, setPage] = useState(1);
  const [searching, setSearching] = useState(false);
  const [products, setProducts] = useState<NormalizedRetailerProduct[]>([]);
  const [comparisons, setComparisons] = useState<RetailerProductComparison[]>([]);
  const [selectedComparison, setSelectedComparison] = useState<RetailerProductComparison | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [searchWarnings, setSearchWarnings] = useState<string[]>([]);

  // Cart state
  const [cart, setCart] = useState<RetailerCart | null>(null);
  const [cartBusy, setCartBusy] = useState(false);

  // Checkout / explicit confirmation modal state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<RetailerPaymentMethod>("upi");
  const [orderNotes, setOrderNotes] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  const [latestOrder, setLatestOrder] = useState<RetailerOrder | null>(null);

  // Orders history
  const [orders, setOrders] = useState<RetailerOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  // Assisted official PKCE flow when Zepto rejects production redirect URI
  const [assistedAuthorizeUrl, setAssistedAuthorizeUrl] = useState<string | null>(null);
  const [assistedState, setAssistedState] = useState<string | null>(null);
  const [assistedCallbackUrl, setAssistedCallbackUrl] = useState("");
  const [completingAssisted, setCompletingAssisted] = useState(false);

  const refreshStatus = useCallback(async () => {
    const res = await fetch("/api/retailers/zepto/status", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as StatusPayload;
      setStatus(data);
    }
  }, []);

  const loadCart = useCallback(async (): Promise<boolean> => {
    if (!status.connected) return false;
    setCartBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/retailers/zepto/cart", { cache: "no-store" });
      const data = (await res.json()) as { cart?: RetailerCart; error?: { message: string } };
      if (!res.ok) throw new Error(data.error?.message ?? "Could not load Zepto cart.");
      if (data.cart) setCart(data.cart);
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load Zepto cart.");
      return false;
    } finally {
      setCartBusy(false);
    }
  }, [status.connected]);

  const loadOrders = useCallback(async () => {
    if (!status.connected) return;
    setOrdersLoading(true);
    try {
      const res = await fetch("/api/retailers/zepto/orders", { cache: "no-store" });
      const data = (await res.json()) as { orders?: RetailerOrder[]; error?: { message: string } };
      if (res.ok && data.orders) setOrders(data.orders);
    } catch {
      // Non-fatal on initial load
    } finally {
      setOrdersLoading(false);
    }
  }, [status.connected]);

  useEffect(() => {
    if (!status.connected) return;
    let cancelled = false;
    async function syncInitial() {
      try {
        const [cartRes, ordersRes] = await Promise.all([
          fetch("/api/retailers/zepto/cart", { cache: "no-store" }),
          fetch("/api/retailers/zepto/orders", { cache: "no-store" }),
        ]);
        if (cancelled) return;
        if (cartRes.ok) {
          const cartData = (await cartRes.json()) as { cart?: RetailerCart };
          if (cartData.cart) setCart(cartData.cart);
        }
        if (ordersRes.ok) {
          const ordersData = (await ordersRes.json()) as { orders?: RetailerOrder[] };
          if (ordersData.orders) setOrders(ordersData.orders);
        }
      } catch {
        // Non-fatal initial sync
      }
    }
    void syncInitial();
    return () => {
      cancelled = true;
    };
  }, [status.connected]);

  async function handleConnect() {
    setConnecting(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch("/api/retailers/zepto/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ next: "/zepto" }),
      });
      const data = (await res.json()) as {
        authorizeUrl?: string;
        error?: { code: string; message: string };
      };
      if (res.ok && data.authorizeUrl) {
        window.location.href = data.authorizeUrl;
        return;
      }

      if (data.error?.code === "REDIRECT_URI_NOT_ALLOWLISTED") {
        const assistedRes = await fetch("/api/retailers/zepto/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ next: "/zepto", mode: "assisted_localhost" }),
        });
        const assistedData = (await assistedRes.json()) as {
          authorizeUrl?: string;
          state?: string;
          error?: { code: string; message: string };
        };
        if (assistedRes.ok && assistedData.authorizeUrl) {
          setAssistedAuthorizeUrl(assistedData.authorizeUrl);
          setAssistedState(assistedData.state ?? null);
          setNotice(
            "Zepto's OAuth server requires its allowlisted http://localhost/callback URI until ZEPTO_OAUTH_CLIENT_ID is whitelisted for paisabasket.vercel.app. Complete the 2-step official Zepto PKCE login below.",
          );
          setConnecting(false);
          return;
        }
      }

      throw new Error(data.error?.message ?? "Could not initiate Zepto OAuth login.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Zepto connection failed.");
      setConnecting(false);
    }
  }

  async function handleCompleteAssistedCallback(e: FormEvent) {
    e.preventDefault();
    if (!assistedCallbackUrl.trim()) return;
    setCompletingAssisted(true);
    setErrorMsg(null);
    try {
      const raw = assistedCallbackUrl.trim().replace(/^["']|["']$/g, "");
      let normalizedUrl = raw;
      if (!/^https?:\/\//i.test(raw)) {
        if (/^(localhost|127\.0\.0\.1)/i.test(raw)) {
          normalizedUrl = `http://${raw}`;
        } else if (raw.includes("code=")) {
          const queryPart = raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : raw;
          normalizedUrl = `http://localhost/callback?${queryPart}`;
        }
      }
      const payload = normalizedUrl.includes("code=")
        ? { callbackUrl: normalizedUrl, state: assistedState }
        : { code: raw, state: assistedState };
      const res = await fetch("/api/retailers/zepto/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        connected?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.connected) {
        throw new Error(data.error?.message ?? "Could not complete Zepto OAuth callback.");
      }
      setAssistedAuthorizeUrl(null);
      setAssistedState(null);
      setAssistedCallbackUrl("");
      setNotice("Zepto account connected via official OAuth 2.1 + PKCE.");
      await refreshStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to complete Zepto connection.");
    } finally {
      setCompletingAssisted(false);
    }
  }

  async function handleDisconnect() {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/retailers/zepto/disconnect", { method: "POST" });
      if (!res.ok) throw new Error("Failed to disconnect Zepto account.");
      setCart(null);
      setProducts([]);
      setComparisons([]);
      setSelectedComparison(null);
      setNotice("Zepto account disconnected and stored credentials revoked.");
      await refreshStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Disconnect failed.");
    } finally {
      setConnecting(false);
    }
  }

  async function runSearch(targetPage = 1) {
    if (!query.trim() && category === "All") return;
    setSearching(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        q: query.trim(),
        page: String(targetPage),
        compare: "true",
      });
      if (category !== "All") params.set("category", category);
      if (location.trim()) params.set("location", location.trim());

      const res = await fetch(`/api/retailers/zepto/search?${params.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        products?: NormalizedRetailerProduct[];
        comparisons?: RetailerProductComparison[];
        hasMore?: boolean;
        warnings?: string[];
        error?: { message: string };
      };
      if (!res.ok) {
        throw new Error(data.error?.message ?? "Zepto product search failed.");
      }
      setProducts(data.products ?? []);
      const cmpList = data.comparisons ?? [];
      setComparisons(cmpList);
      setSelectedComparison(cmpList[0] ?? null);
      setHasMore(Boolean(data.hasMore));
      setPage(targetPage);
      setSearchWarnings(data.warnings ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setSearching(false);
    }
  }

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runSearch(1);
  }

  async function handleAddToCart(productId: string) {
    setCartBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/retailers/zepto/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retailerProductId: productId, quantity: 1 }),
      });
      const data = (await res.json()) as { cart?: RetailerCart; error?: { message: string } };
      if (!res.ok || !data.cart) throw new Error(data.error?.message ?? "Could not add item to Zepto cart.");
      setCart(data.cart);
      setNotice("Added to your live Zepto cart.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Cart add failed.");
    } finally {
      setCartBusy(false);
    }
  }

  async function handleUpdateQty(productId: string, nextQty: number) {
    setCartBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/retailers/zepto/cart", {
        method: nextQty <= 0 ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retailerProductId: productId, quantity: nextQty }),
      });
      const data = (await res.json()) as { cart?: RetailerCart; error?: { message: string } };
      if (!res.ok || !data.cart) throw new Error(data.error?.message ?? "Could not update Zepto cart.");
      setCart(data.cart);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Cart update failed.");
    } finally {
      setCartBusy(false);
    }
  }

  async function openOrderReview() {
    setErrorMsg(null);
    setConfirmChecked(false);
    setIdempotencyKey(
      typeof crypto !== "undefined" && crypto.randomUUID
        ? `zepto-${crypto.randomUUID()}`
        : `zepto-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    );
    const loaded = await loadCart();
    if (loaded) setConfirmOpen(true);
  }

  async function handlePlaceConfirmedOrder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!cart || !confirmChecked || placingOrder) return;
    setPlacingOrder(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/retailers/zepto/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmed: true,
          idempotencyKey,
          expectedTotalPaise: cart.totalPayablePaise,
          paymentMethod,
          notes: orderNotes,
        }),
      });
      const data = (await res.json()) as {
        order?: RetailerOrder;
        error?: { code: string; message: string; details?: { latestCart?: RetailerCart } };
      };
      if (!res.ok || !data.order) {
        if (data.error?.code === "PRICE_CHANGED" && data.error.details?.latestCart) {
          setCart(data.error.details.latestCart);
          setConfirmChecked(false);
        }
        throw new Error(data.error?.message ?? "Could not place Zepto order.");
      }

      setLatestOrder(data.order);
      setConfirmOpen(false);
      setNotice(`Zepto order ${data.order.externalOrderId || data.order.orderId} submitted (${data.order.status}).`);
      await loadCart();
      await loadOrders();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Order placement failed.");
    } finally {
      setPlacingOrder(false);
    }
  }

  return (
    <main id="main-content" className="page-shell zepto-page">
      <section className="section-heading" style={{ alignItems: "center", marginBottom: "24px" }}>
        <div>
          <p className="eyebrow">Official Zepto MCP Adapter</p>
          <h1>Live Zepto Catalog, Cart &amp; Checkout</h1>
          <p className="muted">
            Signed in as <strong>{userEmail}</strong>. Connect your own Zepto account via Zepto&apos;s official OAuth + mobile OTP flow to search live inventory and compare against existing PaisaBasket stores.
          </p>
        </div>
      </section>

      {notice && (
        <div className="info-box" role="status" style={{ marginBottom: "20px" }}>
          <strong>Status</strong>
          <p>{notice}</p>
        </div>
      )}
      {errorMsg && (
        <div className="form-error" role="alert" style={{ marginBottom: "20px" }}>
          <strong>Zepto Integration Alert:</strong> {errorMsg}
        </div>
      )}

      {/* Retailer Connection Card */}
      <Tilt rotationFactor={3}>
        <div className="mp-glow-wrapper" style={{ marginBottom: "28px" }}>
          {status.connected && (
            <GlowEffect mode="breathe" opacity={0.22} blur="strong" colors={["#059669", "#10b981", "#6ee7b7"]} />
          )}
          <section className="panel mp-spotlight-parent zepto-connection-card">
            <Spotlight size={260} color="rgba(16, 185, 129, 0.14)" />
            <div className="section-heading" style={{ alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0 }}>Zepto Account Connection</h2>
                  <span className={`zepto-status-pill ${status.connected ? "live" : status.status === "expired" ? "unverified" : "cached"}`}>
                    {status.connected
                      ? "● Connected"
                      : status.status === "expired"
                        ? "Session Expired"
                        : "Not Connected"}
                  </span>
                </div>
                <p className="small-note" style={{ marginBottom: "6px" }}>
                  Endpoint: <code>https://mcp.zepto.co.in/mcp</code> · OAuth 2.1 + PKCE (`auth.zepto.co.in`)
                </p>
                <p className="small-note" style={{ margin: 0 }}>
                  {status.allowlistNotice}
                </p>
              </div>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                {!status.connected ? (
                  <Magnetic>
                    <button
                      type="button"
                      className="primary-button"
                      disabled={connecting || !status.migrationApplied || !status.encryptionConfigured}
                      onClick={handleConnect}
                    >
                      {connecting ? "Opening Zepto Login…" : "Connect Zepto Account →"}
                    </button>
                  </Magnetic>
                ) : (
                  <>
                    <button type="button" className="secondary-button" onClick={loadCart} disabled={cartBusy}>
                      ↻ Sync Live Cart
                    </button>
                    <button type="button" className="secondary-button" onClick={handleDisconnect} disabled={connecting}>
                      Disconnect Zepto
                    </button>
                  </>
                )}
              </div>
            </div>

            {(!status.migrationApplied || !status.encryptionConfigured) && (
              <div className="cashback-note" style={{ marginTop: "16px" }}>
                <strong>Setup incomplete:</strong>{" "}
                {!status.migrationApplied && "Apply Supabase migration 20261213000000_zepto_mcp_integration.sql. "}
                {!status.encryptionConfigured && "Set server-side ZEPTO_TOKEN_ENCRYPTION_KEY in your environment."}
              </div>
            )}

            {assistedAuthorizeUrl && !status.connected && (
              <div
                className="info-box"
                data-testid="zepto-assisted-pkce"
                style={{ marginTop: "16px", textAlign: "left" }}
              >
                <strong>2-Step Official Zepto OAuth (PKCE via Allowlisted Localhost Callback)</strong>
                <p style={{ marginTop: "6px" }}>
                  1. Open Zepto&apos;s official login page, sign in with your Zepto mobile + OTP, and authorize access.
                </p>
                <a
                  href={assistedAuthorizeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primary-button"
                  style={{ display: "inline-flex", marginTop: "8px", marginBottom: "12px" }}
                >
                  Open Official Zepto Login ↗
                </a>
                <p style={{ marginTop: "4px" }}>
                  2. <strong>Expected browser message:</strong> After Zepto approves your login, the new tab will show <em>&ldquo;This site can&apos;t be reached / localhost refused to connect (ERR_CONNECTION_REFUSED)&rdquo;</em> — that means Zepto login succeeded! Copy the full URL (<code>http://localhost/callback?code=...&amp;state=...</code>) from that tab&apos;s address bar and paste it below:
                </p>
                <form
                  onSubmit={handleCompleteAssistedCallback}
                  style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "8px" }}
                >
                  <input
                    type="text"
                    required
                    placeholder="Paste http://localhost/callback?code=...&state=... (or code)"
                    value={assistedCallbackUrl}
                    onChange={(e) => setAssistedCallbackUrl(e.target.value)}
                    style={{
                      flex: "1 1 280px",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      border: "1px solid var(--line)",
                    }}
                  />
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={completingAssisted || !assistedCallbackUrl.trim()}
                  >
                    {completingAssisted ? "Connecting…" : "Complete Zepto Connection"}
                  </button>
                </form>
              </div>
            )}

            {status.discoveredTools.length > 0 && (
              <div style={{ marginTop: "16px" }}>
                <span className="small-note" style={{ fontWeight: 700 }}>
                  Discovered Zepto MCP tools ({status.discoveredTools.length}):
                </span>
                <div className="zepto-tool-pills">
                  {status.discoveredTools.map((t) => (
                    <span key={t.name} className="zepto-tool-pill" title={t.description || t.name}>
                      {t.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </Tilt>

      {/* Main Grid: Live Search + Comparison & Zepto Cart */}
      <div className="zepto-workspace-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: "24px", minWidth: 0 }}>
          {/* Search Bar */}
          <section className="panel mp-spotlight-parent">
            <Spotlight size={240} color="rgba(16, 185, 129, 0.1)" />
            <p className="eyebrow">Phase 4 · Live Inventory</p>
            <h2>Search Live Zepto Products</h2>
            <form onSubmit={handleSearchSubmit} className="zepto-search-form">
              <div className="zepto-search-inputs">
                <input
                  type="search"
                  placeholder="Search (e.g. Aashirvaad Atta 5 kg, Amul Milk 1L)..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Zepto search query"
                />
                <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category filter">
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Delivery area / pincode"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  aria-label="Delivery location"
                />
              </div>
              <Magnetic disabled={!status.connected || searching}>
                <button type="submit" className="primary-button" disabled={!status.connected || searching}>
                  {searching ? "Searching Zepto…" : "Search Live Zepto →"}
                </button>
              </Magnetic>
            </form>

            {!status.connected && (
              <p className="small-note" style={{ marginTop: "12px" }}>
                Live Zepto prices are never fabricated or hardcoded. Connect your Zepto account above to query live stock and pricing.
              </p>
            )}

            {searchWarnings.length > 0 && (
              <div className="info-box" style={{ marginTop: "14px" }}>
                {searchWarnings.map((w) => (
                  <p key={w} style={{ margin: "4px 0" }}>{w}</p>
                ))}
              </div>
            )}

            {/* Product Results */}
            {products.length > 0 && (
              <div className="zepto-products-grid" style={{ marginTop: "20px" }}>
                {products.map((product) => {
                  const cmp = comparisons.find((c) => c.targetProduct.retailerProductId === product.retailerProductId);
                  return (
                    <Tilt key={product.retailerProductId} rotationFactor={4}>
                      <article className="zepto-product-card mp-spotlight-parent">
                        <Spotlight size={170} color="rgba(16, 185, 129, 0.14)" />
                        <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "flex-start" }}>
                          <PriceStatusBadge status={product.priceStatus} />
                          <span className="small-note" style={{ margin: 0, fontSize: "11px" }}>
                            {product.variantLabel || `${product.quantity} ${product.unit}`}
                          </span>
                        </div>
                        {product.imageUrl && (
                          <div className="zepto-product-img-wrap">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={product.imageUrl} alt={product.productName} />
                          </div>
                        )}
                        <div>
                          <span className="item-category-tag">{product.brand} · {product.category}</span>
                          <h3 style={{ fontSize: "16px", margin: "8px 0 4px" }}>{product.productName}</h3>
                          <div className="zepto-product-price">
                            {product.totalPricePaise > 0 ? money(product.totalPricePaise) : "Unverified"}
                            {product.mrpPaise && product.mrpPaise > product.totalPricePaise && (
                              <span className="zepto-mrp">{money(product.mrpPaise)}</span>
                            )}
                          </div>
                          {product.unitPricePaise > 0 && (
                            <p className="small-note" style={{ margin: "2px 0" }}>
                              Unit rate: {money(product.unitPricePaise)} / {product.unit === "ml" ? "L" : product.unit === "g" ? "kg" : "unit"}
                            </p>
                          )}
                          <p className="small-note" style={{ margin: "2px 0", fontSize: "11px" }}>
                            Verified {new Date(product.lastVerifiedAt).toLocaleTimeString()}
                            {product.deliveryEtaText ? ` · ${product.deliveryEtaText}` : ""}
                          </p>
                        </div>

                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "auto" }}>
                          <button
                            type="button"
                            className="add-item-btn"
                            disabled={!product.available || cartBusy}
                            onClick={() => handleAddToCart(product.retailerProductId)}
                            style={{ flex: 1 }}
                          >
                            {product.available ? "+ Add to Zepto Cart" : "Out of Stock"}
                          </button>
                          {cmp && (
                            <button
                              type="button"
                              className="shop-bill-btn"
                              onClick={() => setSelectedComparison(cmp)}
                            >
                              Compare ({cmp.offers.length})
                            </button>
                          )}
                        </div>
                      </article>
                    </Tilt>
                  );
                })}
              </div>
            )}

            {hasMore && (
              <button
                type="button"
                className="secondary-button"
                style={{ marginTop: "16px" }}
                onClick={() => runSearch(page + 1)}
                disabled={searching}
              >
                Load Page {page + 1} →
              </button>
            )}
          </section>

          {/* Cross-Retailer Normalization & Comparison */}
          {selectedComparison && (
            <section className="panel mp-spotlight-parent">
              <Spotlight size={240} color="rgba(16, 185, 129, 0.1)" />
              <p className="eyebrow">Phase 5 · Normalized Retailer Comparison</p>
              <h2>{selectedComparison.targetProduct.productName}</h2>
              <p className="small-note">
                Comparing live Zepto pricing against matched PaisaBasket retailers for same brand, quantity, unit price, delivery fees, platform fees, and conditional discounts.
              </p>

              <div className="zepto-comparison-list">
                {selectedComparison.offers.map((offer, idx) => (
                  <div
                    key={`${offer.retailer}-${idx}`}
                    className={`zepto-comparison-row ${idx === 0 && offer.available ? "best" : ""}`}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <strong>{offer.retailer}</strong>
                        <PriceStatusBadge status={offer.priceStatus} />
                        <span className="item-category-tag">Match: {offer.matchConfidence}</span>
                      </div>
                      <p className="small-note" style={{ margin: "4px 0" }}>
                        {offer.productName} · {offer.packCount} pack(s) · {money(offer.itemPricePaise)} items +{" "}
                        {money(offer.deliveryFeePaise)} delivery
                        {offer.platformFeePaise > 0 ? ` + ${money(offer.platformFeePaise)} fee` : ""}
                        {offer.unconditionalDiscountPaise > 0
                          ? ` − ${money(offer.unconditionalDiscountPaise)} instant`
                          : ""}
                      </p>
                      {offer.conditionalDiscountRule && (
                        <p className="small-note" style={{ margin: 0, color: "var(--amber-ink)" }}>
                          Conditional offer ({money(offer.conditionalDiscountPaise)}): {offer.conditionalDiscountRule} (not deducted unconditionally)
                        </p>
                      )}
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <strong className="price" style={{ fontSize: "20px" }}>
                        {money(offer.totalPayableNowPaise)}
                      </strong>
                      <span className="small-note" style={{ display: "block", margin: 0, fontSize: "11px" }}>
                        {money(offer.unitPricePerKgOrLPaise)} / {offer.unit === "ml" ? "L" : offer.unit === "g" ? "kg" : "unit"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              {selectedComparison.warnings.map((w) => (
                <p key={w} className="small-note" style={{ marginBottom: "4px" }}>• {w}</p>
              ))}
            </section>
          )}
        </div>

        {/* Right Column: Zepto Cart + Order History */}
        <aside style={{ display: "flex", flexDirection: "column", gap: "24px", minWidth: 0 }}>
          <section className="panel mp-spotlight-parent">
            <Spotlight size={220} color="rgba(16, 185, 129, 0.12)" />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <div>
                <p className="eyebrow" style={{ marginBottom: "4px" }}>Phase 6 · Dedicated Cart</p>
                <h2 style={{ margin: 0 }}>Zepto Cart</h2>
              </div>
              {status.connected && (
                <button type="button" className="shop-bill-btn" onClick={loadCart} disabled={cartBusy}>
                  {cartBusy ? "Syncing…" : "↻ Refresh"}
                </button>
              )}
            </div>

            <div className="info-box" style={{ marginBlock: "14px", padding: "12px 14px" }}>
              <strong>Separate from PaisaBasket local basket</strong>
              <p style={{ fontSize: "12px" }}>
                This cart is managed through Zepto MCP on your authenticated account and may not mirror an unauthenticated or separate native app session.
              </p>
            </div>

            {!cart || cart.items.length === 0 ? (
              <div className="empty-state">
                <strong>Your Zepto cart is empty</strong>
                <p>Search live Zepto products and click Add to Zepto Cart.</p>
              </div>
            ) : (
              <>
                <div className="zepto-cart-items">
                  {cart.items.map((item) => (
                    <div key={item.retailerProductId} className="zepto-cart-row">
                      <div style={{ flex: 1 }}>
                        <strong style={{ fontSize: "14px" }}>{item.productName}</strong>
                        <p className="small-note" style={{ margin: "2px 0" }}>
                          {money(item.unitPricePaise)} × {item.quantity} = <strong>{money(item.lineTotalPaise)}</strong>
                        </p>
                      </div>
                      <div className="zepto-qty-stepper">
                        <button
                          type="button"
                          disabled={cartBusy}
                          onClick={() => handleUpdateQty(item.retailerProductId, item.quantity - 1)}
                          aria-label={`Decrease ${item.productName}`}
                        >
                          −
                        </button>
                        <span>{item.quantity}</span>
                        <button
                          type="button"
                          disabled={cartBusy}
                          onClick={() => handleUpdateQty(item.retailerProductId, item.quantity + 1)}
                          aria-label={`Increase ${item.productName}`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="receipt-totals">
                  <div>
                    <span>Items subtotal</span>
                    <strong>{money(cart.itemsSubtotalPaise)}</strong>
                  </div>
                  {cart.fees.map((f, i) => (
                    <div key={`${f.label}-${i}`}>
                      <span>{f.label}</span>
                      <strong>{f.amountPaise < 0 ? `−${money(Math.abs(f.amountPaise))}` : money(f.amountPaise)}</strong>
                    </div>
                  ))}
                  <div className="receipt-total">
                    <strong>Total Payable</strong>
                    <strong><AnimatedMoney paise={cart.totalPayablePaise} /></strong>
                  </div>
                </div>

                <Magnetic disabled={cartBusy}>
                  <button
                    type="button"
                    className="primary-button"
                    style={{ width: "100%", marginTop: "16px" }}
                    disabled={cartBusy}
                    onClick={openOrderReview}
                  >
                    Review &amp; Confirm Zepto Order →
                  </button>
                </Magnetic>
              </>
            )}
          </section>

          {/* Latest Order Banner & Order History */}
          <section className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <p className="eyebrow" style={{ marginBottom: "4px" }}>Phase 7 · Real Orders</p>
                <h3 style={{ margin: 0 }}>Zepto Order History</h3>
              </div>
              {status.connected && (
                <button type="button" className="shop-bill-btn" onClick={loadOrders} disabled={ordersLoading}>
                  ↻
                </button>
              )}
            </div>

            {latestOrder && (
              <div className="scanned-result-panel" style={{ marginTop: "14px" }}>
                <strong>Order {latestOrder.externalOrderId || latestOrder.orderId}</strong>
                <p className="small-note" style={{ margin: 0 }}>
                  Status: <strong>{latestOrder.status}</strong> · Total: <strong>{money(latestOrder.totalPaise)}</strong>
                </p>
                {latestOrder.paymentActionUrl && (
                  <a
                    href={latestOrder.paymentActionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="primary-button"
                    style={{ marginTop: "8px" }}
                  >
                    Complete Payment in Zepto ↗
                  </a>
                )}
              </div>
            )}

            <div style={{ marginTop: "14px", display: "grid", gap: "10px" }}>
              {orders.length === 0 ? (
                <p className="small-note">No Zepto MCP orders placed yet.</p>
              ) : (
                orders.map((ord) => (
                  <div key={ord.orderId} className="zepto-order-row">
                    <div>
                      <strong>#{ord.externalOrderId || ord.orderId.slice(0, 8)}</strong>
                      <span className="small-note" style={{ display: "block", margin: 0, fontSize: "11px" }}>
                        {new Date(ord.placedAt).toLocaleString()} · {ord.paymentMethod.toUpperCase()}
                      </span>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <strong>{money(ord.totalPaise)}</strong>
                      <span className="zepto-status-pill live" style={{ display: "block", marginTop: "4px" }}>
                        {ord.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Explicit Order Confirmation Modal */}
      <AnimatePresence>
        {confirmOpen && cart && (
          <motion.div
            className="payment-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="zepto-confirm-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.form
              className="payment-modal-card"
              onSubmit={handlePlaceConfirmedOrder}
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
            >
              <div className="payment-modal-header">
                <div>
                  <p className="eyebrow" style={{ margin: 0 }}>Explicit Order Confirmation</p>
                  <h2 id="zepto-confirm-title" style={{ margin: "4px 0 0" }}>
                    Confirm Real Zepto Order ({money(cart.totalPayablePaise)})
                  </h2>
                </div>
                <button
                  type="button"
                  className="payment-close-btn"
                  onClick={() => setConfirmOpen(false)}
                  aria-label="Close confirmation"
                >
                  ✕
                </button>
              </div>
              <div className="payment-body-container">
                <div className="cashback-note" style={{ marginBottom: "14px" }}>
                  <strong>Real Zepto Order Notice:</strong> Zepto MCP is not a sandbox. Confirming places a live order on your Zepto account. If online payment requires action in Zepto, you will receive the official payment link after submission.
                </div>

                <label className="field-label" htmlFor="zepto-payment-method">Payment Method</label>
                <select
                  id="zepto-payment-method"
                  className="payment-text-input"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as RetailerPaymentMethod)}
                >
                  <option value="upi">UPI</option>
                  <option value="cod">Cash on Delivery (COD)</option>
                  <option value="card">Card</option>
                  <option value="wallet">Zepto Cash (Wallet)</option>
                  <option value="upi_reserve">UPI Reserve Pay</option>
                </select>

                <label className="field-label" htmlFor="zepto-order-notes" style={{ marginTop: "12px" }}>
                  Delivery instructions (optional)
                </label>
                <input
                  id="zepto-order-notes"
                  className="payment-text-input"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  maxLength={200}
                  placeholder="Leave at security / ring bell"
                />

                <label style={{ display: "flex", gap: "10px", alignItems: "flex-start", marginTop: "16px", fontSize: "13px" }}>
                  <input
                    type="checkbox"
                    checked={confirmChecked}
                    onChange={(e) => setConfirmChecked(e.target.checked)}
                    required
                  />
                  <span>
                    I have reviewed the latest Zepto cart items and total of <strong>{money(cart.totalPayablePaise)}</strong> and authorize placing this real order.
                  </span>
                </label>

                <div style={{ display: "flex", gap: "10px", marginTop: "20px" }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setConfirmOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="primary-button"
                    style={{ flex: 1 }}
                    disabled={!confirmChecked || placingOrder}
                  >
                    {placingOrder ? "Placing Zepto Order…" : `Place Order (${money(cart.totalPayablePaise)}) →`}
                  </button>
                </div>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
