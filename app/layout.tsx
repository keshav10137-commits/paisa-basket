import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Chatbot } from "./components/chatbot";
import { MotionProvider, PageTransition } from "./components/motion-primitives";
import { AnalyticsPrivacyControl, PostHogAnalyticsProvider } from "./components/posthog-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "PaisaBasket | Compare the whole basket",
  description: "Compare complete grocery baskets, whole packs, fees, and payable-now discounts.",
  applicationName: "PaisaBasket",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "PaisaBasket" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#0d6e4e" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <MotionProvider>
          <PostHogAnalyticsProvider>
            <a className="skip-link" href="#main-content">Skip to content</a>
            <div className="site-header-wrap">
              <header className="site-header">
                <Link href="/" className="brand" aria-label="PaisaBasket home"><span className="brand-mark">₹</span> PaisaBasket</Link>
                <nav aria-label="Main navigation"><Link href="/zepto" style={{ color: "var(--savings)", fontWeight: 700 }}>⚡ Zepto Live</Link><Link href="/cart">🛒 Cart</Link><Link href="/orders">Orders</Link><Link href="/savings">Smart savings</Link><Link href="/alerts">Safety alerts</Link><Link href="/live">Shop sessions</Link><Link href="/#basket">Build a basket <span aria-hidden="true">↗</span></Link><Link href="/?scan=true" style={{ color: "var(--blue)", fontWeight: 700 }}>📷 Scan barcode</Link><Link href="/dashboard">My baskets</Link><Link href="/merchant">Merchant</Link></nav>
              </header>
            </div>
            <PageTransition>{children}</PageTransition>
            <Chatbot />
            <footer className="site-footer">PaisaBasket · Live data Bengaluru · Online payment active (Paytm &amp; UPI). <Link href="/install">Install on your phone</Link> · <AnalyticsPrivacyControl /></footer>
          </PostHogAnalyticsProvider>
        </MotionProvider>
      </body>
    </html>
  );
}


