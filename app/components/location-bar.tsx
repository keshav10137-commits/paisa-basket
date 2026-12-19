import Link from "next/link";
import { BENGALURU_USER_LOCATION } from "../../lib/location";

export function LocationBar({ mapAnchorId = "store-map" }: { mapAnchorId?: string }) {
  return (
    <div className="location-header-bar" role="region" aria-label="Selected Delivery Location">
      <div className="location-badge" style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: "#10b981",
            display: "inline-block",
            boxShadow: "0 0 0 2px rgba(16, 185, 129, 0.25)",
          }}
          aria-hidden="true"
        />
        <span>
          <strong>Sample Bengaluru locations</strong>: {BENGALURU_USER_LOCATION.name}
        </span>
        <a
          href="https://maps.google.com/maps?q=Bengaluru&z=12"
          target="_blank"
          rel="noopener noreferrer"
          className="location-live-link"
          title="Open Bengaluru in Google Maps"
        >
          Google Maps ↗
        </a>
      </div>
      <Link href={`#${mapAnchorId}`} className="map-toggle-btn">
        🗺️ View Store Map &amp; Coverage
      </Link>
    </div>
  );
}
