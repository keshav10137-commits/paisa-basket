export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";

export const SENSITIVE_ROUTE_PREFIXES = [
  "/login",
  "/login/reset-password",
  "/auth",
  "/checkout",
  "/orders",
  "/merchant/payments",
  "/zepto",
] as const;

export interface PostHogRuntimeConfig {
  key: string | null;
  host: string;
  uiHost: string;
  nodeEnv: string;
  enabledInCurrentEnv: boolean;
  configured: boolean;
  replayEnabled: boolean;
}

const PLACEHOLDER_KEYS = new Set([
  "",
  "phc_your_project_api_key_here",
  "your_posthog_key_here",
  "replace_with_posthog_project_key",
]);

function normalizeHost(rawHost: string | undefined): string {
  const trimmed = rawHost?.trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_POSTHOG_HOST;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://localhost")) {
    return trimmed;
  }
  return DEFAULT_POSTHOG_HOST;
}

function deriveUiHost(apiHost: string): string {
  if (apiHost.includes("eu.i.posthog.com")) return "https://eu.posthog.com";
  if (apiHost.includes("us.i.posthog.com")) return "https://us.posthog.com";
  return apiHost;
}

export function getPostHogConfig(env: {
  key?: string;
  host?: string;
  nodeEnv?: string;
  enableDev?: string;
  enableReplay?: string;
} = {}): PostHogRuntimeConfig {
  const rawKey = (env.key ?? process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "").trim();
  const key = rawKey && !PLACEHOLDER_KEYS.has(rawKey) && !rawKey.startsWith("phx_") ? rawKey : null;
  const host = normalizeHost(env.host ?? process.env.NEXT_PUBLIC_POSTHOG_HOST);
  const nodeEnv = env.nodeEnv ?? process.env.NODE_ENV ?? "development";
  const enableDev = (env.enableDev ?? process.env.NEXT_PUBLIC_POSTHOG_ENABLE_DEV ?? "").trim() === "true";
  const enabledInCurrentEnv = nodeEnv === "production" || (nodeEnv === "development" && enableDev);
  const replayEnabled = (env.enableReplay ?? process.env.NEXT_PUBLIC_POSTHOG_ENABLE_REPLAY ?? "false").trim() !== "false";

  return {
    key,
    host,
    uiHost: deriveUiHost(host),
    nodeEnv,
    enabledInCurrentEnv,
    configured: Boolean(key),
    replayEnabled: enabledInCurrentEnv && Boolean(key) && replayEnabled,
  };
}

export function isSensitiveRoute(pathname: string): boolean {
  const normalized = pathname.split("?")[0]?.split("#")[0] || "/";
  return SENSITIVE_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}
