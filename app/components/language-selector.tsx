"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  getLocaleDirection,
  isSupportedLocale,
  LOCALE_COOKIE_NAME,
  LOCALE_METADATA,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  type AppLocale,
} from "../../i18n/config";

export function LanguageSelector() {
  const router = useRouter();
  const activeLocale = useLocale();
  const t = useTranslations("nav");
  const [selected, setSelected] = useState<AppLocale>(
    isSupportedLocale(activeLocale) ? activeLocale : "en",
  );
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (isSupportedLocale(activeLocale)) {
      document.documentElement.lang = activeLocale;
      document.documentElement.dir = getLocaleDirection(activeLocale);
    }
  }, [activeLocale]);

  useEffect(() => {
    let cancelled = false;
    async function syncPreference() {
      try {
        const res = await fetch("/api/preferences/locale", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          locale?: string;
          authenticated?: boolean;
          persistedInSupabase?: boolean;
        };
        if (
          data.authenticated &&
          data.persistedInSupabase &&
          isSupportedLocale(data.locale) &&
          data.locale !== activeLocale
        ) {
          localStorage.setItem(LOCALE_STORAGE_KEY, data.locale);
          setSelected(data.locale);
          document.documentElement.lang = data.locale;
          document.documentElement.dir = getLocaleDirection(data.locale);
          startTransition(() => router.refresh());
          return;
        }
      } catch {
        // Ignore network errors during initial preference sync.
      }

      const savedLocal =
        typeof window !== "undefined" ? localStorage.getItem(LOCALE_STORAGE_KEY) : null;
      if (!cancelled && isSupportedLocale(savedLocal) && savedLocal !== activeLocale) {
        document.cookie = `${LOCALE_COOKIE_NAME}=${savedLocal}; path=/; max-age=31536000; samesite=lax`;
        document.documentElement.lang = savedLocal;
        document.documentElement.dir = getLocaleDirection(savedLocal);
        startTransition(() => router.refresh());
      }
    }

    void syncPreference();
    return () => {
      cancelled = true;
    };
  }, [activeLocale, router]);

  async function handleChange(nextLocale: AppLocale) {
    setSelected(nextLocale);
    if (typeof window !== "undefined") {
      localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
      document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = nextLocale;
      document.documentElement.dir = getLocaleDirection(nextLocale);
    }

    try {
      await fetch("/api/preferences/locale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: nextLocale }),
      });
    } catch {
      // Local cookie and storage already updated for guest persistence.
    }

    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <div className="language-selector-wrap">
      <label htmlFor="language-selector" className="sr-only">
        {t("selectLanguage")}
      </label>
      <select
        id="language-selector"
        data-testid="language-selector"
        className="language-selector"
        aria-label={t("selectLanguage")}
        value={selected}
        disabled={isPending}
        onChange={(e) => {
          const val = e.target.value;
          if (isSupportedLocale(val)) {
            void handleChange(val);
          }
        }}
      >
        {SUPPORTED_LOCALES.map((code) => {
          const info = LOCALE_METADATA[code];
          return (
            <option key={code} value={code}>
              {info.nativeName === info.englishName
                ? info.nativeName
                : `${info.nativeName} (${info.englishName})`}
            </option>
          );
        })}
      </select>
    </div>
  );
}
