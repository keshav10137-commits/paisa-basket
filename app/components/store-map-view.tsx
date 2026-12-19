"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import type { Shop, UserLocation } from "../../lib/types";
import { BENGALURU_USER_LOCATION } from "../../lib/location";
import { Spotlight } from "./motion-primitives";

interface StoreMapViewProps {
  shops: Shop[];
  userLocation?: UserLocation;
  defaultExpanded?: boolean;
}

export function StoreMapView({
  shops,
  userLocation = BENGALURU_USER_LOCATION,
  defaultExpanded = true,
}: StoreMapViewProps) {
  const tHome = useTranslations("home");
  const tMap = useTranslations("map");
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [filter, setFilter] = useState<"all" | "nearby" | "quick">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredShops = shops.filter((shop) => {
    // Filter by category/distance
    if (filter === "nearby" && (shop.distanceKm ?? 99) > 3.0) return false;
    if (filter === "quick" && (shop.deliveryEtaMin ?? 99) > 20) return false;

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = shop.name.toLowerCase().includes(q);
      const matchLocality = (shop.locality ?? "").toLowerCase().includes(q);
      const matchAddress = (shop.address ?? "").toLowerCase().includes(q);
      return matchName || matchLocality || matchAddress;
    }
    return true;
  });

  return (
    <section className="store-map-section" aria-label="Bengaluru Store Mapping and Coverage">
      <div className="store-map-heading">
        <div>
          <h3>🗺️ {tHome("mapHeading")}</h3>
          <p>
            {tMap("pinnedLocation")}: <strong>{userLocation.name}</strong> ({userLocation.area})
          </p>
        </div>
        <button
          className="map-toggle-btn"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
        >
          {isExpanded ? `▲ ${tHome("hideMap")}` : `▼ ${tHome("showMap")}`}
        </button>
      </div>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Embedded Google Map iframe centered at Bengaluru */}
            <div className="map-iframe-container">
              <iframe
                src={userLocation.embedMapUrl}
                title="Bengaluru sample store map"
                loading="lazy"
                allowFullScreen
              />
            </div>

            {/* Controls: Filter Tabs & Search */}
            <div className="store-coverage-controls">
              <div className="store-coverage-tabs">
                <button
                  className={`store-coverage-tab ${filter === "all" ? "active" : ""}`}
                  onClick={() => setFilter("all")}
                >
                  {tMap("allStores")} ({shops.length})
                </button>
                <button
                  className={`store-coverage-tab ${filter === "nearby" ? "active" : ""}`}
                  onClick={() => setFilter("nearby")}
                >
                  {tMap("nearby")}
                </button>
                <button
                  className={`store-coverage-tab ${filter === "quick" ? "active" : ""}`}
                  onClick={() => setFilter("quick")}
                >
                  {tMap("quickDelivery")}
                </button>
              </div>

              <div style={{ minWidth: 200, flex: "0 1 240px" }}>
                <input
                  type="text"
                  placeholder={tMap("searchPlaceholder")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    fontSize: 13,
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    outline: "none",
                  }}
                />
              </div>
            </div>

            {/* Proximity Grid */}
            <div className="store-proximity-grid">
              {filteredShops.map((shop, idx) => (
                <div key={`map-shop-${shop.id}-${idx}`} className="store-proximity-card mp-spotlight-parent">
                  <Spotlight size={160} color="rgba(16, 185, 129, 0.12)" />
                <div>
                  <div className="store-proximity-head">
                    <strong>{shop.name}</strong>
                  </div>
                  <div className="store-pills-row" style={{ marginTop: 6 }}>
                    {shop.distanceKm !== undefined && (
                      <span className="distance-pill">
                        📍 {shop.distanceKm} {tMap("kmAway")}
                      </span>
                    )}
                    {shop.deliveryEtaMin !== undefined && (
                      <span className="eta-pill">
                        ⚡ ~{shop.deliveryEtaMin} {tMap("mins")}
                      </span>
                    )}
                  </div>
                  <p className="store-address-text">
                    {shop.locality ? <strong>{shop.locality} · </strong> : null}
                    {shop.address || "Bengaluru, Karnataka"}
                  </p>
                </div>

                <div className="store-proximity-actions">
                  {shop.lat && shop.lng && (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${shop.lat},${shop.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="store-map-link"
                      title="Open directions in Google Maps"
                    >
                      🧭 {tMap("directions")} ↗
                    </a>
                  )}
                  {shop.phone && (
                    <a href={`tel:${shop.phone}`} className="store-map-link">
                      📞 {tMap("call")}
                    </a>
                  )}
                  <a href={`/merchant`} className="store-map-link">
                    🧾 {tMap("bills")}
                  </a>
                </div>
              </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
