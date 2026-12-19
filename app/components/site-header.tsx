"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { LanguageSelector } from "./language-selector";

export function SiteHeader() {
  const tNav = useTranslations("nav");
  const tCommon = useTranslations("common");

  return (
    <div className="site-header-wrap">
      <header className="site-header">
        <Link href="/" className="brand" aria-label={tCommon("brand")}>
          <span className="brand-mark">₹</span> {tCommon("brand")}
        </Link>
        <nav aria-label="Main navigation">
          <Link href="/zepto" style={{ color: "var(--savings)", fontWeight: 700 }}>
            ⚡ {tNav("zeptoLive")}
          </Link>
          <Link href="/cart">🛒 {tNav("cart")}</Link>
          <Link href="/orders">{tNav("orders")}</Link>
          <Link href="/savings">{tNav("savings")}</Link>
          <Link href="/alerts">{tNav("alerts")}</Link>
          <Link href="/live">{tNav("live")}</Link>
          <Link href="/#basket">
            {tNav("buildBasket")} <span aria-hidden="true">↗</span>
          </Link>
          <Link href="/?scan=true" style={{ color: "var(--blue)", fontWeight: 700 }}>
            📷 {tNav("scanBarcode")}
          </Link>
          <Link href="/dashboard">{tNav("dashboard")}</Link>
          <Link href="/merchant">{tNav("merchant")}</Link>
          <LanguageSelector />
        </nav>
      </header>
    </div>
  );
}
