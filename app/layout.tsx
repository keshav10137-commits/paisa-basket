import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import {
  Noto_Sans,
  Noto_Sans_Bengali,
  Noto_Sans_Devanagari,
  Noto_Sans_Kannada,
  Noto_Sans_Malayalam,
  Noto_Sans_Tamil,
  Noto_Sans_Telugu,
} from "next/font/google";
import { getLocaleDirection } from "../i18n/config";
import { Chatbot } from "./components/chatbot";
import { MotionProvider, PageTransition } from "./components/motion-primitives";
import { AnalyticsPrivacyControl, PostHogAnalyticsProvider } from "./components/posthog-provider";
import { SiteHeader } from "./components/site-header";
import "./globals.css";

const notoSans = Noto_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-sans",
  display: "swap",
});
const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-devanagari",
  display: "swap",
});
const notoTelugu = Noto_Sans_Telugu({
  subsets: ["telugu"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-telugu",
  display: "swap",
});
const notoTamil = Noto_Sans_Tamil({
  subsets: ["tamil"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-tamil",
  display: "swap",
});
const notoKannada = Noto_Sans_Kannada({
  subsets: ["kannada"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-kannada",
  display: "swap",
});
const notoMalayalam = Noto_Sans_Malayalam({
  subsets: ["malayalam"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-malayalam",
  display: "swap",
});
const notoBengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-bengali",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PaisaBasket | Compare the whole basket",
  description: "Compare complete grocery baskets, whole packs, fees, and payable-now discounts.",
  applicationName: "PaisaBasket",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "PaisaBasket" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#0d6e4e" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  const tCommon = await getTranslations("common");
  const dir = getLocaleDirection(locale);
  const fontVars = [
    notoSans.variable,
    notoDevanagari.variable,
    notoTelugu.variable,
    notoTamil.variable,
    notoKannada.variable,
    notoMalayalam.variable,
    notoBengali.variable,
  ].join(" ");

  return (
    <html lang={locale} dir={dir} className={fontVars}>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <MotionProvider>
            <PostHogAnalyticsProvider>
              <a className="skip-link" href="#main-content">
                {tCommon("skipToContent")}
              </a>
              <SiteHeader />
              <PageTransition>{children}</PageTransition>
              <Chatbot />
              <footer className="site-footer">
                {tCommon("footerLine")} <Link href="/install">{tCommon("installLink")}</Link> ·{" "}
                <AnalyticsPrivacyControl />
              </footer>
            </PostHogAnalyticsProvider>
          </MotionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
