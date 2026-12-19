import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import enMessages from "../messages/en.json";
import {
  deepMergeMessages,
  detectBrowserLocale,
  isSupportedLocale,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  type AppLocale,
  type TranslationDict,
} from "./config";

const messageLoaders: Record<AppLocale, () => Promise<{ default: TranslationDict }>> = {
  en: () => import("../messages/en.json"),
  hi: () => import("../messages/hi.json"),
  te: () => import("../messages/te.json"),
  ta: () => import("../messages/ta.json"),
  kn: () => import("../messages/kn.json"),
  ml: () => import("../messages/ml.json"),
  bn: () => import("../messages/bn.json"),
  mr: () => import("../messages/mr.json"),
  es: () => import("../messages/es.json"),
  fr: () => import("../messages/fr.json"),
  de: () => import("../messages/de.json"),
};

export async function loadMessagesForLocale(locale: AppLocale): Promise<TranslationDict> {
  if (locale === "en") return enMessages as TranslationDict;
  try {
    const mod = await messageLoaders[locale]();
    return deepMergeMessages(enMessages as TranslationDict, mod.default);
  } catch {
    return enMessages as TranslationDict;
  }
}

export async function resolveServerLocale(): Promise<AppLocale> {
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
  if (cookieLocale && isSupportedLocale(cookieLocale)) {
    return normalizeLocale(cookieLocale);
  }

  const headerStore = await headers();
  return detectBrowserLocale(headerStore.get("accept-language"));
}

export default getRequestConfig(async () => {
  const locale = await resolveServerLocale();
  const messages = await loadMessagesForLocale(locale);
  return {
    locale,
    messages,
  };
});
