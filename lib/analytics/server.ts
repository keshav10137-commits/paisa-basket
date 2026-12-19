import { getPostHogConfig } from "./config";
import { CONSENT_HEADER_NAME } from "./consent";
import {
  sanitizeAnalyticsProperties,
  type AnalyticsEventMap,
  type AnalyticsEventName,
} from "./events";

export function requestHasAnalyticsConsent(request: Request | undefined): boolean {
  if (!request) return false;
  return request.headers.get(CONSENT_HEADER_NAME) === "granted";
}

export interface ServerCaptureOptions {
  distinctId: string;
  insertId: string;
  consentGranted: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  configOverride?: ReturnType<typeof getPostHogConfig>;
}

/**
 * Sends a server-confirmed PostHog event with $insert_id deduplication.
 * Uses only NEXT_PUBLIC_POSTHOG_KEY (project ingestion key), never throws,
 * and skips capture unless consent is granted and the environment is enabled.
 */
export async function captureServerEvent<E extends AnalyticsEventName>(
  eventName: E,
  properties: AnalyticsEventMap[E],
  options: ServerCaptureOptions,
): Promise<boolean> {
  if (!options.consentGranted) return false;
  const distinctId = options.distinctId?.trim();
  if (!distinctId || distinctId.includes("@")) return false;

  const config = options.configOverride ?? getPostHogConfig();
  if (!config.configured || !config.key || !config.enabledInCurrentEnv) return false;

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 3000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const cleanProps = sanitizeAnalyticsProperties({
      currency: "INR",
      device_category: "server",
      ...(properties as Record<string, unknown>),
    });

    const response = await fetchFn(`${config.host}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: config.key,
        event: eventName,
        distinct_id: distinctId,
        properties: {
          ...cleanProps,
          $insert_id: options.insertId,
        },
        timestamp: new Date().toISOString(),
      }),
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
