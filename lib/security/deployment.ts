const SECRET_VALUE_IN_PUBLIC_RE =
  /^(re_|phx_|sntry[a-z]*_|sk_live_|sk_test_)/i;

const PRIVATE_ENV_NAMES = [
  "GROQ_API_KEY",
  "ZEPTO_OAUTH_CLIENT_SECRET",
  "ZEPTO_TOKEN_ENCRYPTION_KEY",
  "RESEND_API_KEY",
  "N8N_WEBHOOK_SECRET",
  "SENTRY_AUTH_TOKEN",
  "UPSTASH_REDIS_REST_TOKEN",
  "DATABASE_URL",
  "DIRECT_URL",
] as const;

export function isLocalDatabaseHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1";
}

export function validateDatabaseTlsUrl(
  rawUrl: string | undefined,
  nodeEnv = process.env.NODE_ENV,
): { ok: true } | { ok: false; reason: string } {
  if (!rawUrl || !rawUrl.trim()) {
    return { ok: true };
  }

  try {
    const parsed = new URL(rawUrl.trim());
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode === "disable") {
      return { ok: false, reason: "Database URL must not set sslmode=disable." };
    }
    if (nodeEnv === "production" && !isLocalDatabaseHost(parsed.hostname)) {
      if (sslMode !== "require" && sslMode !== "verify-ca" && sslMode !== "verify-full") {
        return {
          ok: false,
          reason: "Production database URLs must enforce TLS (sslmode=require or verify-full).",
        };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "Invalid database URL format." };
  }
}

export function auditPublicEnvExposure(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const issues: string[] = [];

  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith("NEXT_PUBLIC_") || !value) continue;
    if (SECRET_VALUE_IN_PUBLIC_RE.test(value.trim())) {
      issues.push(`${key} appears to contain a private API secret.`);
    }
  }

  for (const privateKey of PRIVATE_ENV_NAMES) {
    const publicMirror = `NEXT_PUBLIC_${privateKey}`;
    if (env[publicMirror]) {
      issues.push(`${publicMirror} must never be exposed with a NEXT_PUBLIC_ prefix.`);
    }
  }

  return issues;
}

export function shouldEnforceHttpsRedirect(
  requestUrl: string,
  forwardedProto: string | null,
  hostHeader: string | null,
  nodeEnv = process.env.NODE_ENV,
): string | null {
  if (nodeEnv !== "production") return null;

  try {
    const url = new URL(requestUrl);
    const effectiveHost = (hostHeader || url.host).split(",")[0]?.trim().toLowerCase() ?? "";
    const hostname = effectiveHost.split(":")[0] ?? "";
    if (!hostname || isLocalDatabaseHost(hostname)) {
      return null;
    }

    const proto = forwardedProto?.split(",")[0]?.trim().toLowerCase() || url.protocol.replace(":", "");
    if (proto === "http") {
      url.protocol = "https:";
      url.host = effectiveHost;
      return url.toString();
    }
    return null;
  } catch {
    return null;
  }
}
