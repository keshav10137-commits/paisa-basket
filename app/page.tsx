"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, useMemo, useEffect, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { normalizeQuantity } from "@/lib/compare";
import { demoCatalog } from "@/lib/demo-data";
import { BENGALURU_USER_LOCATION, enrichShopsWithLocation } from "@/lib/location";
import type { PaymentMethod, Product } from "@/lib/types";
import { LiveDataBadge, PaymentControls } from "./components/ui";
import { Basket3D } from "./components/basket-3d";
import { LocationBar } from "./components/location-bar";
import { StoreMapView } from "./components/store-map-view";
import { BarcodeScannerModal } from "./components/barcode-scanner-modal";
import {
  AnimatedGroup,
  AnimatedNumber,
  GlowEffect,
  InfiniteSlider,
  Magnetic,
  Spotlight,
  Tilt,
} from "./components/motion-primitives";
import { trackGroceryEvent } from "@/lib/analytics/client";
import { GROCERY_EVENTS } from "@/lib/analytics/events";

type InputUnit = "g" | "kg" | "ml" | "l";
type Entry = { value: string; unit: InputUnit };

const defaultEntries: Record<string, Entry> = {
  rice: { value: "2", unit: "kg" },
  oil: { value: "1", unit: "l" },
  milk: { value: "1", unit: "l" },
};

const presets: { name: string; items: Record<string, Entry> }[] = [
  {
    name: "Bengaluru Essentials (3 items)",
    items: {
      rice: { value: "2", unit: "kg" as InputUnit },
      oil: { value: "1", unit: "l" as InputUnit },
      milk: { value: "1", unit: "l" as InputUnit },
    },
  },
  {
    name: "Weekly Family Ration (6 items)",
    items: {
      "aashirvaad-superior-mp-chakki-atta-5kg": { value: "5", unit: "kg" as InputUnit },
      rice: { value: "2", unit: "kg" as InputUnit },
      "tata-sampann-unpolished-toor-dal-1kg": { value: "1", unit: "kg" as InputUnit },
      oil: { value: "1", unit: "l" as InputUnit },
      "tata-salt-vacuum-evaporated-iodized-1kg": { value: "1", unit: "kg" as InputUnit },
      "tata-tea-premium-desh-ki-chai-500g": { value: "500", unit: "g" as InputUnit },
    },
  },
  {
    name: "Breakfast & Quick Bites (5 items)",
    items: {
      milk: { value: "1", unit: "l" as InputUnit },
      "modern-classic-sandwich-white-bread-500g": { value: "500", unit: "g" as InputUnit },
      "amul-pasteurised-salted-butter-500g": { value: "500", unit: "g" as InputUnit },
      "maggi-2-minute-masala-instant-noodles-250g": { value: "250", unit: "g" as InputUnit },
      "britannia-good-day-cashew-cookies-250g": { value: "250", unit: "g" as InputUnit },
    },
  },
  {
    name: "Household Care (4 items)",
    items: {
      "surf-excel-easy-wash-detergent-powder-1kg": { value: "1", unit: "kg" as InputUnit },
      "vim-dishwash-gel-lemon-deep-clean-liquid-500g": { value: "500", unit: "g" as InputUnit },
      "lizol-disinfectant-floor-cleaner-citrus-floor-1kg": { value: "1", unit: "kg" as InputUnit },
      "harpic-power-plus-10x-disinfectant-toilet-cleaner-500g": { value: "500", unit: "g" as InputUnit },
    },
  },
];

function BasketBuilder() {
  const router = useRouter();
  const params = useSearchParams();
  const tHome = useTranslations("home");
  const tBuilder = useTranslations("builder");
  const tCat = useTranslations("categories");
  const tProd = useTranslations("products");

  const CATEGORY_KEYS: Record<string, string> = {
    Staples: "staples",
    Dairy: "dairy",
    Vegetables: "vegetables",
    Fruits: "fruits",
    Beverages: "beverages",
    Snacks: "snacks",
    Bakery: "bakery",
    Spices: "spices",
    Household: "household",
    "Personal Care": "personal_care",
  };
  const translateCategory = (cat: string) => {
    const key = CATEGORY_KEYS[cat];
    return key ? tCat(key) : cat;
  };
  const translateProductDesc = (prodId: string, fallback: string) => {
    try {
      return tProd.has(prodId) ? tProd(prodId) : fallback;
    } catch {
      return fallback;
    }
  };

  const [entries, setEntries] = useState<Record<string, Entry>>(() => {
    if (params.has("items")) {
      const selected = params.get("items")!.split(",").filter(Boolean);
      const res: Record<string, Entry> = {};
      for (const id of selected) {
        const prod = demoCatalog.products.find((p) => p.id === id);
        const qVal = params.get(id);
        const num = qVal ? Number(qVal) : 1000;
        res[id] = {
          value: prod?.unit === "g" ? String(num >= 1000 ? num / 1000 : num) : String(num >= 1000 ? num / 1000 : num),
          unit: num >= 1000 ? (prod?.unit === "g" ? "kg" : "l") : (prod?.unit === "g" ? "g" : "ml"),
        };
      }
      return Object.keys(res).length > 0 ? res : defaultEntries;
    }
    return defaultEntries;
  });

  const enrichedShops = useMemo(
    () => enrichShopsWithLocation(demoCatalog.shops, BENGALURU_USER_LOCATION),
    []
  );

  const [method, setMethod] = useState<PaymentMethod>(
    params.get("payment") === "card" ? "card" : params.get("payment") === "cash" ? "cash" : "upi"
  );
  const [eligible, setEligible] = useState(params.get("eligible") !== "off");
  const [budget, setBudget] = useState(params.get("budget") ?? "350");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Catalog search & category filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [scannerToggled, setScannerToggled] = useState(false);
  const showBarcodeScanner = scannerToggled || params.get("scan") === "true";

  function handleCloseScanner() {
    setScannerToggled(false);
    if (params.get("scan") === "true") {
      const nextParams = new URLSearchParams(params.toString());
      nextParams.delete("scan");
      const url = nextParams.toString() ? `/?${nextParams.toString()}` : "/";
      router.replace(url, { scroll: false });
    }
  }

  useEffect(() => {
    const handleOpen = () => setScannerToggled(true);
    const handleHash = () => {
      if (typeof window !== "undefined" && (window.location.hash === "#scan" || window.location.hash === "#scan-barcode")) {
        setScannerToggled(true);
      }
    };
    handleHash();
    window.addEventListener("open-barcode-scanner", handleOpen);
    window.addEventListener("hashchange", handleHash);
    return () => {
      window.removeEventListener("open-barcode-scanner", handleOpen);
      window.removeEventListener("hashchange", handleHash);
    };
  }, []);

  function handleProductScanned(prod: Product, qtyValue: string = "1", unit?: "g" | "kg" | "ml" | "l") {
    setEntries((prev) => ({
      ...prev,
      [prod.id]: {
        value: qtyValue,
        unit: unit ?? (prod.unit === "g" ? "kg" : "l"),
      },
    }));
    setError(null);
  }

  const categories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of demoCatalog.products) {
      if (p.category) cats.add(p.category);
    }
    return ["All", ...Array.from(cats)];
  }, []);

  const searchResults = useMemo(() => {
    let list = demoCatalog.products;
    if (selectedCategory !== "All") {
      list = list.filter((p) => p.category === selectedCategory);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
    }
    return list.slice(0, 36);
  }, [searchQuery, selectedCategory]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      trackGroceryEvent(
        GROCERY_EVENTS.PRODUCT_SEARCHED,
        {
          query_length: trimmed.length,
          product_category: selectedCategory === "All" ? undefined : selectedCategory,
          result_count: searchResults.length,
          page_name: "/",
          feature_name: "catalog_search",
        },
        { dedupeKey: `${trimmed.length}:${selectedCategory}:${searchResults.length}` },
      );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [searchQuery, selectedCategory, searchResults.length]);

  const activeProductIds = Object.keys(entries);
  const empty = activeProductIds.length === 0 || Object.values(entries).every((e) => !e.value.trim());

  function addItemToBasket(prod: Product) {
    setEntries((prev) => ({
      ...prev,
      [prod.id]: {
        value: prod.unit === "g" ? "1" : "1",
        unit: prod.unit === "g" ? "kg" : "l",
      },
    }));
    setError(null);
    trackGroceryEvent(GROCERY_EVENTS.PRODUCT_VIEWED, {
      product_id: prod.id,
      product_category: prod.category ?? "Uncategorized",
      page_name: "/",
      feature_name: "basket_builder",
    });
  }

  function removeItemFromBasket(id: string) {
    setEntries((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const query = new URLSearchParams({ payment: method, eligible: eligible ? "on" : "off", budget });
      const included = demoCatalog.products.filter((p) => entries[p.id] && entries[p.id].value.trim());
      if (!included.length) throw new Error("Add at least one item to compare.");

      for (const p of included) {
        query.set(
          p.id,
          String(normalizeQuantity(Number(entries[p.id].value), entries[p.id].unit, p.unit))
        );
      }
      if (
        budget &&
        (!Number.isFinite(Number(budget)) ||
          Number(budget) < 0 ||
          !Number.isSafeInteger(Math.round(Number(budget) * 100)) ||
          Math.abs(Number(budget) * 100 - Math.round(Number(budget) * 100)) > 0.000001)
      ) {
        throw new Error("Enter a valid budget with at most two decimal places.");
      }
      query.set("items", included.map((p) => p.id).join(","));
      setError(null);
      setPending(true);
      router.push(`/compare?${query}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check your quantities.");
    }
  }

  return (
    <section id="basket" className="builder-section">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{tBuilder("eyebrow")}</p>
          <h2>{tHome("buildTitle")}</h2>
          <p className="muted">
            {tBuilder("subtitle")}
          </p>
        </div>
        <LiveDataBadge />
      </div>

      <div className="presets-bar" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--muted)", marginRight: "4px" }}>
            {tBuilder("presetsLabel")}
          </span>
          {presets.map((pr) => (
            <button
              key={pr.name}
              type="button"
              className="preset-btn"
              onClick={() => {
                setEntries(pr.items);
                setError(null);
              }}
            >
              {pr.name}
            </button>
          ))}
        </div>
        <Magnetic>
          <button
            type="button"
            className="barcode-scan-trigger-btn"
            onClick={() => setScannerToggled(true)}
            title="Scan product barcode with camera or photo"
          >
            📷 Scan Product Barcode
          </button>
        </Magnetic>
      </div>

      <form onSubmit={submit} className="builder-grid" aria-busy={pending}>
        <div className="panel mp-spotlight-parent">
          <Spotlight size={280} color="rgba(16, 185, 129, 0.1)" />
          <div className="section-heading">
            <div>
              <h3>{tBuilder("yourItems")} (<AnimatedNumber value={activeProductIds.length} />)</h3>
              <p className="muted" style={{ fontSize: "13px", margin: 0 }}>
                {tBuilder("itemsSubtitle")}
              </p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setEntries(defaultEntries);
                setMethod("upi");
                setEligible(true);
                setError(null);
              }}
            >
              {tBuilder("resetEssentials")}
            </button>
          </div>

          <div className="basket-items">
            <AnimatePresence initial={false}>
              {activeProductIds.map((pId) => {
                const p = demoCatalog.products.find((prod) => prod.id === pId);
                if (!p) return null;
                return (
                  <motion.div
                    className="basket-row"
                    key={p.id}
                    layout="position"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="basket-item-meta">
                      <label htmlFor={`${p.id}-quantity`}>
                        <strong>{p.name}</strong>
                        <span className="item-category-tag">{p.category ?? "Grocery"}</span>
                      </label>
                      <button
                        type="button"
                        className="basket-remove-btn"
                        onClick={() => removeItemFromBasket(p.id)}
                      >
                        ✕ {tBuilder("remove")}
                      </button>
                    </div>
                  <div className="quantity-control">
                    <input
                      id={`${p.id}-quantity`}
                      aria-label={`${p.name} quantity`}
                      type="number"
                      min="0.001"
                      step="any"
                      inputMode="decimal"
                      placeholder="—"
                      value={entries[p.id]?.value ?? ""}
                      onChange={(e) =>
                        setEntries((current) => ({
                          ...current,
                          [p.id]: { ...current[p.id], value: e.target.value },
                        }))
                      }
                    />
                    <select
                      aria-label={`${p.name} unit`}
                      value={entries[p.id]?.unit ?? (p.unit === "g" ? "kg" : "l")}
                      onChange={(e) =>
                        setEntries((current) => ({
                          ...current,
                          [p.id]: { ...current[p.id], unit: e.target.value as InputUnit },
                        }))
                      }
                    >
                      {(p.unit === "g" ? ["kg", "g"] : ["l", "ml"]).map((u) => (
                        <option value={u} key={u}>
                          {u === "l" ? "L" : u}
                        </option>
                      ))}
                    </select>
                  </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "16px 0" }}>
            <button
              type="button"
              className="text-button"
              onClick={() => setEntries({})}
            >
              {tBuilder("clearBasket")}
            </button>
            <span className="small-note">{activeProductIds.length} {tBuilder("itemsInBasket")}</span>
          </div>

          {/* Catalog search and product selector */}
          <div className="catalog-browser">
            <div className="section-heading" style={{ marginBottom: "12px", alignItems: "center" }}>
              <div>
                <strong style={{ fontSize: "16px" }}>{tBuilder("browseTitle")}</strong>
                <p className="muted" style={{ fontSize: "12px", margin: 0 }}>
                  {tBuilder("browseSubtitle")}
                </p>
              </div>
              <button
                type="button"
                className="barcode-scan-trigger-btn"
                onClick={() => setScannerToggled(true)}
              >
                📷 {tHome("scanButton")}
              </button>
            </div>

            <div className="catalog-search-box">
              <span aria-hidden="true">🔍</span>
              <input
                type="search"
                placeholder="Search products (e.g. Atta, Basmati Rice, Tata Salt, Maggi, Paneer, Soap...)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search catalog products"
              />
            </div>

            <div className="category-pills" role="tablist">
              {categories.map((cat) => (
                <button
                  type="button"
                  key={cat}
                  className={`category-pill ${selectedCategory === cat ? "active" : ""}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div style={{ marginBottom: "14px" }}>
              <InfiniteSlider
                gap={8}
                speed={28}
                speedOnHover={10}
                reverse
                showPauseToggle={false}
                pauseLabel="category pills"
              >
                {categories
                  .filter((c) => c !== "All")
                  .map((cat) => (
                    <button
                      type="button"
                      key={`slider-${cat}`}
                      className={`mp-marquee-pill ${selectedCategory === cat ? "active" : ""}`}
                      onClick={() => setSelectedCategory(cat)}
                      style={{ padding: "5px 12px", fontSize: "11px" }}
                    >
                      <span className="mp-marquee-dot" aria-hidden="true" />
                      {translateCategory(cat)}
                    </button>
                  ))}
              </InfiniteSlider>
            </div>

            <div className="catalog-results">
              {searchResults.map((prod) => {
                const isAdded = Boolean(entries[prod.id]);
                return (
                  <div className={`catalog-item-card mp-spotlight-parent ${isAdded ? "in-basket" : ""}`} key={prod.id}>
                    <Spotlight size={140} color="rgba(16, 185, 129, 0.14)" />
                    <div>
                      <strong>{prod.name}</strong>
                      <small style={{ display: "block", color: "var(--muted)", marginTop: "2px" }}>
                        {translateProductDesc(prod.id, `${translateCategory(prod.category ?? "Staples")} · base unit: ${prod.unit}`)}
                      </small>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      className={`add-item-btn ${isAdded ? "added" : ""}`}
                      onClick={() => addItemToBasket(prod)}
                    >
                      {isAdded ? "✓ Added to basket" : "+ Add to basket"}
                    </motion.button>
                  </div>
                );
              })}
            </div>
          </div>

          <PaymentControls
            method={method}
            eligible={eligible}
            onMethod={setMethod}
            onEligible={setEligible}
            disabled={pending}
          />
        </div>

        <Tilt rotationFactor={4} style={{ position: "sticky", top: "98px" }}>
          <aside className="panel budget-panel mp-spotlight-parent">
            <Spotlight size={260} color="rgba(16, 185, 129, 0.14)" />
            <GlowEffect
              mode="breathe"
              opacity={empty ? 0.05 : 0.14}
              blur="strong"
              duration={7}
            />
            <p className="eyebrow">{tBuilder("budgetEyebrow")}</p>
            <h3>
              {tBuilder("budgetHeading")}
            </h3>
            <label className="field-label" htmlFor="budget">
              {tBuilder("budgetLabel")}
            </label>
            <div className="budget-input">
              <span aria-hidden="true">₹</span>
              <input
                id="budget"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder={tBuilder("budgetOptional")}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </div>
            <p className="small-note">{tBuilder("budgetHint")}</p>
            <div className="info-box">
              <strong>{tBuilder("compareInfoTitle")}</strong>
              <p>
                {tBuilder("compareInfoBody")}
              </p>
            </div>
            {empty && (
              <div className="empty-state" role="status">
                <strong>{tBuilder("emptyTitle")}</strong>
                <p>{tBuilder("emptyBody")}</p>
              </div>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <Magnetic style={{ width: "100%", marginTop: "28px" }} disabled={empty || pending} intensity={0.22}>
              <button className="primary-button" style={{ marginTop: 0 }} disabled={empty || pending} type="submit">
                <span>
                  {pending ? (
                    tBuilder("comparing")
                  ) : (
                    <>
                      {tBuilder("compareAction")} (<AnimatedNumber value={activeProductIds.length} />)
                    </>
                  )}
                </span>
                <span aria-hidden="true">→</span>
              </button>
            </Magnetic>
            <p className="small-note">{tBuilder("footerNote")}</p>
          </aside>
        </Tilt>
      </form>

      {/* Bengaluru Store Mapping & Proximity Engine */}
      <div id="store-map">
        <StoreMapView shops={enrichedShops} userLocation={BENGALURU_USER_LOCATION} />
      </div>

      {/* Product Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={showBarcodeScanner}
        onClose={handleCloseScanner}
        onProductScanned={handleProductScanned}
      />
    </section>
  );
}

export default function Home() {
  const tHome = useTranslations("home");
  const featuredShops = useMemo(() => demoCatalog.shops.slice(0, 14), []);

  return (
    <main id="main-content" className="page-shell">
      <LocationBar mapAnchorId="store-map" />
      <section className="hero">
        <AnimatedGroup preset="blur-slide" stagger={0.07}>
          <p className="eyebrow">{tHome("eyebrow")}</p>
          <h1>
            {tHome("title")}
          </h1>
          <p className="hero-copy">
            {tHome("subtitle")}
          </p>
          <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", margin: "28px 0 20px" }}>
            <Magnetic>
              <a className="primary-button hero-cta" style={{ margin: 0 }} href="#basket">
                {tHome("compareButton")} <span aria-hidden="true">→</span>
              </a>
            </Magnetic>
            <Magnetic>
              <Link
                className="barcode-scan-trigger-btn"
                style={{ minHeight: "56px", padding: "16px 22px", fontSize: "15px", textDecoration: "none" }}
                href="/#scan-barcode"
              >
                📷 {tHome("scanButton")}
              </Link>
            </Magnetic>
          </div>
          <LiveDataBadge location="Bengaluru Central" />
        </AnimatedGroup>
        <Tilt rotationFactor={6}>
          <div className="hero-visual-stage mp-spotlight-parent">
            <GlowEffect mode="breathe" opacity={0.28} blur="stronger" duration={8} />
            <Spotlight size={260} color="rgba(16, 185, 129, 0.2)" />
            <Basket3D shopName="Bengaluru Grocery Basket" />
          </div>
        </Tilt>
      </section>
      <div className="trust-line">
        <span>01 <strong>Live Bengaluru Data</strong></span>
        <span>02 <strong>50+ stores geocoded</strong></span>
        <span>03 <strong>Distance &amp; ETA calculated</strong></span>
      </div>
      <section className="mp-marquee-section" aria-label="Featured Bengaluru grocery stores">
        <div className="mp-marquee-header">
          <span className="mp-marquee-label">50+ Bengaluru Stores Compared Live</span>
          <span className="small-note" style={{ margin: 0 }}>Hover to slow · Pause anytime</span>
        </div>
        <InfiniteSlider gap={12} speed={36} speedOnHover={12} pauseLabel="featured Bengaluru stores">
          {featuredShops.map((shop) => (
            <a
              key={`marquee-${shop.id}`}
              href="#store-map"
              className="mp-marquee-pill"
              style={{ textDecoration: "none" }}
            >
              <span className="mp-marquee-dot" aria-hidden="true" />
              <span>{shop.name}</span>
              <span className="mp-marquee-meta">
                {shop.deliveryFeePaise === 0 ? "Free delivery" : `₹${Math.round(shop.deliveryFeePaise / 100)} fee`}
              </span>
            </a>
          ))}
        </InfiniteSlider>
      </section>
      <Suspense fallback={<p role="status">Loading your basket…</p>}>
        <BasketBuilder />
      </Suspense>
    </main>
  );
}
