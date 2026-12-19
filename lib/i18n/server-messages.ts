import { cookies, headers } from "next/headers";
import {
  deepMergeMessages,
  detectBrowserLocale,
  isSupportedLocale,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  type AppLocale,
  type TranslationDict,
} from "../../i18n/config";
import enMessages from "../../messages/en.json";
import { loadMessagesForLocale } from "../../i18n/request";

export async function getRequestLocale(request?: Request): Promise<AppLocale> {
  if (request) {
    const cookieHeader = request.headers.get("cookie") ?? "";
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE_NAME}=([^;]+)`));
    const cookieVal = match?.[1] ? decodeURIComponent(match[1]) : undefined;
    if (cookieVal && isSupportedLocale(cookieVal)) {
      return normalizeLocale(cookieVal);
    }
    return detectBrowserLocale(request.headers.get("accept-language"));
  }

  try {
    const cookieStore = await cookies();
    const cookieLocale = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
    if (cookieLocale && isSupportedLocale(cookieLocale)) {
      return normalizeLocale(cookieLocale);
    }
    const headerStore = await headers();
    return detectBrowserLocale(headerStore.get("accept-language"));
  } catch {
    return "en";
  }
}

function resolveKey(dict: TranslationDict, path: string): string | undefined {
  const parts = path.split(".");
  let current: string | TranslationDict | undefined = dict;
  for (const part of parts) {
    if (!current || typeof current !== "object") return undefined;
    current = current[part];
  }
  return typeof current === "string" ? current : undefined;
}

export async function tApi(locale: AppLocale, key: string): Promise<string> {
  const messages = await loadMessagesForLocale(locale);
  return (
    resolveKey(messages, `api.${key}`) ??
    resolveKey(enMessages as TranslationDict, `api.${key}`) ??
    key
  );
}

export async function tEmail(
  locale: AppLocale,
  key: string,
  params?: Record<string, string>,
): Promise<string> {
  const messages = await loadMessagesForLocale(locale);
  let template =
    resolveKey(messages, `emails.${key}`) ??
    resolveKey(enMessages as TranslationDict, `emails.${key}`) ??
    key;

  if (params) {
    for (const [paramKey, paramVal] of Object.entries(params)) {
      template = template.replaceAll(`{${paramKey}}`, paramVal);
    }
  }
  return template;
}

export function getMergedMessagesSync(
  override: TranslationDict | undefined,
): TranslationDict {
  return deepMergeMessages(enMessages as TranslationDict, override);
}
