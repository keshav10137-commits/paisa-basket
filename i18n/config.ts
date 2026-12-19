export const SUPPORTED_LOCALES = [
  "en",
  "hi",
  "te",
  "ta",
  "kn",
  "ml",
  "bn",
  "mr",
  "es",
  "fr",
  "de",
] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = "en";
export const LOCALE_COOKIE_NAME = "pb_locale";
export const LOCALE_STORAGE_KEY = "paisabasket_locale";

export interface LocaleInfo {
  code: AppLocale;
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
}

export const LOCALE_METADATA: Record<AppLocale, LocaleInfo> = {
  en: { code: "en", nativeName: "English", englishName: "English", dir: "ltr" },
  hi: { code: "hi", nativeName: "हिन्दी", englishName: "Hindi", dir: "ltr" },
  te: { code: "te", nativeName: "తెలుగు", englishName: "Telugu", dir: "ltr" },
  ta: { code: "ta", nativeName: "தமிழ்", englishName: "Tamil", dir: "ltr" },
  kn: { code: "kn", nativeName: "ಕನ್ನಡ", englishName: "Kannada", dir: "ltr" },
  ml: { code: "ml", nativeName: "മലയാളം", englishName: "Malayalam", dir: "ltr" },
  bn: { code: "bn", nativeName: "বাংলা", englishName: "Bengali", dir: "ltr" },
  mr: { code: "mr", nativeName: "मराठी", englishName: "Marathi", dir: "ltr" },
  es: { code: "es", nativeName: "Español", englishName: "Spanish", dir: "ltr" },
  fr: { code: "fr", nativeName: "Français", englishName: "French", dir: "ltr" },
  de: { code: "de", nativeName: "Deutsch", englishName: "German", dir: "ltr" },
};

const RTL_LOCALES = new Set<string>(["ar", "he", "ur", "fa"]);

export function getLocaleDirection(locale: string): "ltr" | "rtl" {
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return RTL_LOCALES.has(base) ? "rtl" : "ltr";
}

export function isSupportedLocale(value: unknown): value is AppLocale {
  return (
    typeof value === "string" &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}

export function normalizeLocale(raw: string | null | undefined): AppLocale {
  if (!raw || typeof raw !== "string") return DEFAULT_LOCALE;
  const cleaned = raw.trim().toLowerCase();
  if (isSupportedLocale(cleaned)) return cleaned;
  const primary = cleaned.split(/[-_]/)[0];
  if (primary && isSupportedLocale(primary)) return primary;
  return DEFAULT_LOCALE;
}

/**
 * Parses an HTTP Accept-Language header (e.g. "hi-IN,hi;q=0.9,en-US;q=0.8")
 * and returns the highest-priority supported AppLocale, falling back to "en".
 */
export function detectBrowserLocale(acceptLanguage: string | null | undefined): AppLocale {
  if (!acceptLanguage || !acceptLanguage.trim()) return DEFAULT_LOCALE;

  const candidates = acceptLanguage
    .split(",")
    .map((part) => {
      const [tagPart, ...params] = part.trim().split(";");
      const qParam = params.find((p) => p.trim().startsWith("q="));
      const q = qParam ? Number.parseFloat(qParam.trim().slice(2)) : 1;
      return {
        tag: (tagPart ?? "").trim(),
        q: Number.isFinite(q) ? q : 0,
      };
    })
    .filter((entry) => entry.tag.length > 0 && entry.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const candidate of candidates) {
    const cleaned = candidate.tag.toLowerCase();
    if (isSupportedLocale(cleaned)) return cleaned;
    const primary = cleaned.split(/[-_]/)[0];
    if (primary && isSupportedLocale(primary)) return primary;
  }

  return DEFAULT_LOCALE;
}

export type TranslationDict = { [key: string]: string | TranslationDict };

/**
 * Deep-merges a target locale dictionary onto the English base dictionary so
 * any missing key automatically falls back to English.
 */
export function deepMergeMessages(
  base: TranslationDict,
  override: TranslationDict | undefined,
): TranslationDict {
  if (!override) return base;
  const result: TranslationDict = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const baseVal = result[key];
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      baseVal &&
      typeof baseVal === "object" &&
      !Array.isArray(baseVal)
    ) {
      result[key] = deepMergeMessages(baseVal, value);
    } else if (typeof value === "string" && value.trim().length > 0) {
      result[key] = value;
    }
  }
  return result;
}
