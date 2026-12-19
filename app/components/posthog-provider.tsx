"use client";

import { Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { hasSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/client";
import {
  applyConsentChange,
  identifyUser,
  resetIdentity,
  syncSessionRecordingForPath,
  trackAuthEvent,
  trackPageView,
} from "@/lib/analytics/client";
import { AUTH_EVENTS } from "@/lib/analytics/events";
import {
  readAnalyticsConsent,
  subscribeAnalyticsConsent,
  writeAnalyticsConsent,
  type AnalyticsConsentState,
} from "@/lib/analytics/consent";
import { getPostHogConfig } from "@/lib/analytics/config";

function subscribeNothing() {
  return () => {};
}

function useConsentState(): AnalyticsConsentState {
  return useSyncExternalStore(
    subscribeAnalyticsConsent,
    readAnalyticsConsent,
    () => "unknown",
  );
}

function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

function PostHogPageTracker({ consent }: { consent: AnalyticsConsentState }) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";

  useEffect(() => {
    if (consent !== "granted") {
      syncSessionRecordingForPath(pathname);
      return;
    }
    syncSessionRecordingForPath(pathname);
    trackPageView(pathname, search);
  }, [pathname, search, consent]);

  return null;
}

export function AnalyticsPrivacyControl() {
  const isClient = useIsClient();
  const consent = useConsentState();
  const [open, setOpen] = useState(false);

  if (!isClient) return null;

  const choose = (next: "granted" | "denied") => {
    writeAnalyticsConsent(next);
    applyConsentChange(next === "granted");
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        className="analytics-footer-btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        Analytics: {consent === "granted" ? "On" : consent === "denied" ? "Off" : "Not set"}
      </button>
      {open && (
        <div
          className="analytics-consent-banner panel"
          role="dialog"
          aria-label="Analytics privacy preferences"
        >
          <div>
            <strong>Product analytics preferences</strong>
            <p className="small-note" style={{ margin: "4px 0 0" }}>
              Optional privacy-first analytics help improve grocery comparisons. We never collect passwords, OTPs, emails, delivery addresses, or payment details.
            </p>
          </div>
          <div className="analytics-consent-actions">
            <button type="button" className="secondary-button" onClick={() => choose("denied")}>
              Decline
            </button>
            <button type="button" className="primary-button" onClick={() => choose("granted")}>
              Accept analytics
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function PostHogAnalyticsProvider({ children }: { children: ReactNode }) {
  const isClient = useIsClient();
  const consent = useConsentState();
  const config = getPostHogConfig();

  useEffect(() => {
    applyConsentChange(consent === "granted");
  }, [consent]);

  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    let unsub: (() => void) | undefined;

    try {
      const supabase = createClient();

      if (consent === "granted") {
        supabase.auth
          .getUser()
          .then(({ data }) => {
            if (data.user && !data.user.is_anonymous) {
              identifyUser(data.user.id);
            }
          })
          .catch(() => {});
      }

      const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
          if (consent === "granted") {
            trackAuthEvent(AUTH_EVENTS.LOGOUT_COMPLETED, {
              page_name: window.location.pathname,
              feature_name: "auth",
            });
          }
          resetIdentity();
          return;
        }
        if (
          consent === "granted" &&
          session?.user &&
          !session.user.is_anonymous &&
          (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED")
        ) {
          const isNewSignup =
            Boolean(session.user.created_at) &&
            Date.now() - Date.parse(session.user.created_at) < 120_000;
          identifyUser(session.user.id);
          if (event === "SIGNED_IN") {
            trackAuthEvent(
              isNewSignup ? AUTH_EVENTS.SIGNUP_COMPLETED : AUTH_EVENTS.LOGIN_COMPLETED,
              { method: "email", page_name: window.location.pathname, feature_name: "auth" },
              { dedupeKey: `${session.user.id}:${event}` },
            );
          }
        }
      });

      unsub = () => authListener.subscription.unsubscribe();
    } catch {
      // Ignore auth listener initialization errors safely.
    }

    return () => {
      unsub?.();
    };
  }, [consent]);

  const showBanner = isClient && config.configured && config.enabledInCurrentEnv && consent === "unknown";

  return (
    <>
      <Suspense fallback={null}>
        <PostHogPageTracker consent={consent} />
      </Suspense>
      {children}
      {showBanner && (
        <div
          className="analytics-consent-banner panel"
          role="region"
          aria-label="Analytics consent"
        >
          <div>
            <strong>Help improve PaisaBasket</strong>
            <p className="small-note" style={{ margin: "4px 0 0" }}>
              Allow privacy-safe PostHog product analytics? No emails, passwords, OTPs, addresses, or payment details are ever sent.
            </p>
          </div>
          <div className="analytics-consent-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={() => writeAnalyticsConsent("denied")}
            >
              Decline
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => writeAnalyticsConsent("granted")}
            >
              Accept
            </button>
          </div>
        </div>
      )}
    </>
  );
}
