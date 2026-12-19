"use client";

import posthog from "posthog-js";
import { getPostHogConfig, isSensitiveRoute, type PostHogRuntimeConfig } from "./config";
import { hasAnalyticsConsent } from "./consent";
import {
  detectDeviceCategory,
  sanitizeAnalyticsProperties,
  type AnalyticsEventMap,
  type AnalyticsEventName,
  type AuthEventMap,
  type GroceryEventMap,
  type TravelEventMap,
} from "./events";

interface PostHogAdapter {
  init: (apiKey: string, options: Record<string, unknown>) => void;
  opt_in_capturing: () => void;
  opt_out_capturing: () => void;
  capture: (eventName: string, properties?: Record<string, unknown>) => void;
  identify: (distinctId: string, properties?: Record<string, unknown>) => void;
  reset: () => void;
  startSessionRecording?: () => void;
  stopSessionRecording?: () => void;
  get_distinct_id?: () => string;
}

let adapter: PostHogAdapter = posthog as unknown as PostHogAdapter;
let initialized = false;
let lastIdentifiedUserId: string | null = null;
let lastPageviewKey: string | null = null;
const sentDedupeKeys = new Set<string>();
const MAX_DEDUPE_KEYS = 200;

function rememberDedupeKey(key: string): boolean {
  if (sentDedupeKeys.has(key)) return false;
  if (sentDedupeKeys.size >= MAX_DEDUPE_KEYS) {
    const oldest = sentDedupeKeys.values().next().value;
    if (oldest) sentDedupeKeys.delete(oldest);
  }
  sentDedupeKeys.add(key);
  return true;
}

/** Testing helper: resets module state and optionally injects a fake PostHog client. */
export function __resetAnalyticsForTests(mockAdapter?: PostHogAdapter) {
  adapter = mockAdapter ?? (posthog as unknown as PostHogAdapter);
  initialized = false;
  lastIdentifiedUserId = null;
  lastPageviewKey = null;
  sentDedupeKeys.clear();
}

export function isAnalyticsInitialized(): boolean {
  return initialized;
}

export function initPostHog(overrideConfig?: PostHogRuntimeConfig): boolean {
  if (typeof window === "undefined") return false;
  if (initialized) return true;

  const config = overrideConfig ?? getPostHogConfig();
  if (!config.configured || !config.key || !config.enabledInCurrentEnv) return false;
  if (!hasAnalyticsConsent()) return false;

  try {
    adapter.init(config.key, {
      api_host: config.host,
      ui_host: config.uiHost,
      defaults: "2025-11-30",
      capture_pageview: false,
      capture_pageleave: false,
      autocapture: false,
      opt_out_capturing_by_default: true,
      disable_session_recording: true,
      mask_all_text: false,
      respect_dnt: true,
      ip: false,
      person_profiles: "identified_only",
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "[data-ph-mask], [data-sensitive], input, textarea",
        recordCrossOriginIframes: false,
      },
      before_send: (event: { event?: string; properties?: Record<string, unknown> } | null) => {
        if (!event || !hasAnalyticsConsent()) return null;
        if (event.properties) {
          event.properties = sanitizeAnalyticsProperties(event.properties);
        }
        return event;
      },
    });
    adapter.opt_in_capturing();
    initialized = true;
    return true;
  } catch {
    return false;
  }
}

export function applyConsentChange(granted: boolean, overrideConfig?: PostHogRuntimeConfig): void {
  if (typeof window === "undefined") return;
  if (granted) {
    const ready = initPostHog(overrideConfig);
    if (ready) {
      try {
        adapter.opt_in_capturing();
      } catch {
        // Ignore SDK opt-in failures safely.
      }
    }
    return;
  }

  lastIdentifiedUserId = null;
  lastPageviewKey = null;
  if (!initialized) return;
  try {
    adapter.stopSessionRecording?.();
    adapter.opt_out_capturing();
    adapter.reset();
  } catch {
    // Ignore SDK opt-out failures safely.
  }
}

export function syncSessionRecordingForPath(pathname: string, overrideConfig?: PostHogRuntimeConfig): void {
  if (!initialized) return;
  const config = overrideConfig ?? getPostHogConfig();
  try {
    if (!config.replayEnabled || !hasAnalyticsConsent() || isSensitiveRoute(pathname)) {
      adapter.stopSessionRecording?.();
      return;
    }
    adapter.startSessionRecording?.();
  } catch {
    // Ignore replay toggle errors safely.
  }
}

export function identifyUser(userId: string): boolean {
  if (!userId || typeof userId !== "string") return false;
  const trimmed = userId.trim();
  // Never pass email addresses or blank identifiers as distinct_id
  if (!trimmed || trimmed.includes("@")) return false;
  if (!hasAnalyticsConsent()) return false;
  if (!initialized && !initPostHog()) return false;
  if (lastIdentifiedUserId === trimmed) return false;

  try {
    adapter.identify(trimmed, {
      auth_provider: "supabase",
    });
    lastIdentifiedUserId = trimmed;
    return true;
  } catch {
    return false;
  }
}

export function resetIdentity(): boolean {
  lastIdentifiedUserId = null;
  lastPageviewKey = null;
  if (!initialized) return false;
  try {
    adapter.stopSessionRecording?.();
    adapter.reset();
    return true;
  } catch {
    return false;
  }
}

export function trackPageView(pathname: string, search: string = ""): boolean {
  if (typeof window === "undefined") return false;
  if (!hasAnalyticsConsent()) return false;
  if (!initialized && !initPostHog()) return false;

  const cleanPath = pathname.split("?")[0]?.split("#")[0] || "/";
  const normalizedKey = search ? `${cleanPath}?${search}` : cleanPath;
  if (lastPageviewKey === normalizedKey) return false;
  lastPageviewKey = normalizedKey;

  try {
    const safeUrl = `${window.location.origin}${cleanPath}`;
    adapter.capture("$pageview", {
      $current_url: safeUrl,
      $pathname: cleanPath,
      page_name: cleanPath,
      device_category: detectDeviceCategory(),
      sensitive_route: isSensitiveRoute(cleanPath),
    });
    return true;
  } catch {
    return false;
  }
}

export function captureEvent<E extends AnalyticsEventName>(
  eventName: E,
  properties: AnalyticsEventMap[E],
  options?: { dedupeKey?: string },
): boolean {
  if (!hasAnalyticsConsent()) return false;
  if (!initialized && !initPostHog()) return false;
  if (options?.dedupeKey && !rememberDedupeKey(`${eventName}:${options.dedupeKey}`)) {
    return false;
  }

  try {
    const sanitized = sanitizeAnalyticsProperties({
      currency: "INR",
      device_category: detectDeviceCategory(),
      ...(properties as Record<string, unknown>),
    });
    adapter.capture(eventName, sanitized);
    return true;
  } catch {
    return false;
  }
}

export function trackGroceryEvent<E extends keyof GroceryEventMap>(
  eventName: E,
  properties: GroceryEventMap[E],
  options?: { dedupeKey?: string },
): boolean {
  return captureEvent(eventName, properties as AnalyticsEventMap[E], options);
}

export function trackTravelEvent<E extends keyof TravelEventMap>(
  eventName: E,
  properties: TravelEventMap[E],
  options?: { dedupeKey?: string },
): boolean {
  return captureEvent(eventName, properties as AnalyticsEventMap[E], options);
}

export function trackAuthEvent<E extends keyof AuthEventMap>(
  eventName: E,
  properties: AuthEventMap[E],
  options?: { dedupeKey?: string },
): boolean {
  return captureEvent(eventName, properties as AnalyticsEventMap[E], options);
}
