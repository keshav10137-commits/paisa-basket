export type AnalyticsConsentState = "granted" | "denied" | "unknown";

export const CONSENT_STORAGE_KEY = "pb_analytics_consent_v1";
export const CONSENT_EVENT_NAME = "pb:analytics-consent";
export const CONSENT_HEADER_NAME = "x-analytics-consent";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function readAnalyticsConsent(): AnalyticsConsentState {
  if (!isBrowser()) return "unknown";
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (raw === "granted" || raw === "denied") return raw;
    return "unknown";
  } catch {
    return "unknown";
  }
}

export function hasAnalyticsConsent(): boolean {
  return readAnalyticsConsent() === "granted";
}

export function writeAnalyticsConsent(state: Exclude<AnalyticsConsentState, "unknown">): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, state);
    window.dispatchEvent(new CustomEvent(CONSENT_EVENT_NAME, { detail: state }));
  } catch {
    // Ignore storage quota or private-mode errors safely.
  }
}

export function subscribeAnalyticsConsent(
  listener: (state: AnalyticsConsentState) => void,
): () => void {
  if (typeof window === "undefined") return () => {};

  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<AnalyticsConsentState>).detail;
    listener(detail === "granted" || detail === "denied" ? detail : readAnalyticsConsent());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === CONSENT_STORAGE_KEY) {
      listener(readAnalyticsConsent());
    }
  };

  window.addEventListener(CONSENT_EVENT_NAME, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CONSENT_EVENT_NAME, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

export function getAnalyticsConsentHeader(): Record<string, string> {
  const consent = readAnalyticsConsent();
  if (consent === "unknown") return {};
  return { [CONSENT_HEADER_NAME]: consent };
}
